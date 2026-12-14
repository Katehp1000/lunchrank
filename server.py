import base64
import binascii
import json
import math
import os
import re
import threading
import time
from calendar import monthrange
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "3000"))
SCHOOLCAFE_API = "https://webapis.schoolcafe.com/api"
SCHOOLCAFE_THUMBNAIL_API = "https://onlineservice.primeroedge.com/SchoolCafeAPIs/api/GetThumbnailImage"
SCHOOLCAFE_SCHOOL_ID = "9b99298c-40e1-49b9-9b76-47b4dd3378fc"
SCHOOLCAFE_MENU_URL = "https://www.schoolcafe.com/WCSDNutrition"
RATINGS_FILE = ROOT / "data" / "ratings.json"
RATINGS_LOCK = threading.Lock()
YEAR_MENU_ARCHIVE_FILE = ROOT / "data" / "school-year-menus.json"
YEAR_MENU_LOCK = threading.Lock()
CATEGORY_ORDER = ["ENTREES", "FRUITS", "VEGETABLES", "GRAINS", "MILK", "OTHER"]
YEAR_MENU_CACHE = {}
YEAR_MENU_CACHE_TTL = 60 * 60
EVERGREEN_ENTREE_PATTERN = re.compile(r"\buncrustable\b", re.IGNORECASE)
IMAGE_CACHE = {}
IMAGE_CACHE_LOCK = threading.Lock()
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
}
VOTER_ID_PATTERN = re.compile(r"^[0-9a-f-]{36}$", re.IGNORECASE)


def valid_school_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except ValueError:
        return False


def api_date(value):
    return datetime.strptime(value, "%Y-%m-%d").strftime("%m/%d/%Y")


def valid_image_id(value):
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        return str(value)
    if isinstance(value, str) and re.fullmatch(r"\d{1,12}", value):
        return value
    return None


def school_year_start(date):
    year = date.year if date.month >= 8 else date.year - 1
    return datetime(year, 8, 1)


def request_schoolcafe(url):
    try:
        with urlopen(url, timeout=12) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        raise RuntimeError("SchoolCafe returned HTTP {}.".format(error.code)) from error
    except URLError as error:
        raise RuntimeError("Could not reach the SchoolCafe menu service.") from error


def get_thumbnail(image_id):
    with IMAGE_CACHE_LOCK:
        cached = IMAGE_CACHE.get(image_id)
        if cached and time.monotonic() - cached["fetchedAt"] < 24 * 60 * 60:
            return cached["contentType"], cached["data"]

    encoded_image = request_schoolcafe(
        "{}?menuItemId={}".format(SCHOOLCAFE_THUMBNAIL_API, image_id)
    )
    if not isinstance(encoded_image, str) or not encoded_image or len(encoded_image) > 8_000_000:
        raise ValueError("SchoolCafe returned an invalid food thumbnail.")
    try:
        image_data = base64.b64decode(encoded_image, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ValueError("SchoolCafe returned an invalid food thumbnail.") from error

    if image_data.startswith(b"\xff\xd8\xff"):
        content_type = "image/jpeg"
    elif image_data.startswith(b"\x89PNG\r\n\x1a\n"):
        content_type = "image/png"
    elif image_data.startswith(b"RIFF") and image_data[8:12] == b"WEBP":
        content_type = "image/webp"
    else:
        raise ValueError("SchoolCafe returned an unsupported food thumbnail.")

    with IMAGE_CACHE_LOCK:
        if len(IMAGE_CACHE) >= 500:
            oldest_id = min(IMAGE_CACHE, key=lambda key: IMAGE_CACHE[key]["fetchedAt"])
            del IMAGE_CACHE[oldest_id]
        IMAGE_CACHE[image_id] = {
            "fetchedAt": time.monotonic(),
            "contentType": content_type,
            "data": image_data,
        }
    return content_type, image_data


def fetch_year_menu(date):
    year_start = school_year_start(date)
    cache_key = year_start.year
    school_year = "{}-{}".format(year_start.year, year_start.year + 1)

    with YEAR_MENU_LOCK:
        cached = YEAR_MENU_CACHE.get(cache_key)
        if cached and time.monotonic() - cached["fetchedAt"] < YEAR_MENU_CACHE_TTL:
            records = cached["records"]
        else:
            try:
                with YEAR_MENU_ARCHIVE_FILE.open("r", encoding="utf-8") as archive_file:
                    records = json.load(archive_file)
                if not isinstance(records, list):
                    raise ValueError("School-year menu archive must contain a list.")
            except FileNotFoundError:
                records = []

            known_records = {
                (record["schoolYear"], record["date"], record["name"].casefold(), record["category"]): record
                for record in records
                if isinstance(record, dict)
                and isinstance(record.get("schoolYear"), str)
                and isinstance(record.get("date"), str)
                and isinstance(record.get("name"), str)
                and isinstance(record.get("category"), str)
            }
            month = year_start.month
            year = year_start.year
            while (year, month) <= (date.year, date.month):
                last_day = monthrange(year, month)[1]
                start_date = datetime(year, month, 1).strftime("%m/%d/%Y")
                end_date = datetime(year, month, last_day).strftime("%m/%d/%Y")
                query = urlencode({
                    "SchoolId": SCHOOLCAFE_SCHOOL_ID,
                    "StartDate": start_date,
                    "EndDate": end_date,
                    "ServingLine": "HS LUNCH",
                    "MealType": "Lunch",
                })
                monthly = request_schoolcafe(
                    "{}/CalendarView/GetMonthlyMenuitems?{}".format(SCHOOLCAFE_API, query)
                )
                if isinstance(monthly, list):
                    for day_menu in monthly:
                        if not isinstance(day_menu, dict):
                            continue
                        served_date = day_menu.get("Servingdate")
                        if not isinstance(served_date, str) or not valid_school_date(served_date):
                            continue
                        for category in day_menu.get("Category", []):
                            if not isinstance(category, dict):
                                continue
                            category_name = category.get("Name") or "OTHER"
                            if category_name.upper() == "CONDIMENTS":
                                continue
                            for item in category.get("Items", []):
                                if not isinstance(item, dict):
                                    continue
                                name = item.get("Desc")
                                if not isinstance(name, str) or not name.strip():
                                    continue
                                name = name.strip()
                                key = (
                                    school_year,
                                    served_date,
                                    name.casefold(),
                                    category_name,
                                )
                                image_id = valid_image_id(item.get("PEMenuItemId"))
                                if key in known_records:
                                    existing = known_records[key]
                                    if image_id and not existing.get("imageId"):
                                        existing["imageId"] = image_id
                                    continue
                                record = {
                                    "schoolYear": school_year,
                                    "date": served_date,
                                    "name": name,
                                    "category": category_name,
                                }
                                if image_id:
                                    record["imageId"] = image_id
                                known_records[key] = record
                                records.append(record)
                month += 1
                if month == 13:
                    month = 1
                    year += 1

            YEAR_MENU_ARCHIVE_FILE.parent.mkdir(parents=True, exist_ok=True)
            temporary_file = YEAR_MENU_ARCHIVE_FILE.with_suffix(".json.tmp")
            with temporary_file.open("w", encoding="utf-8") as archive_file:
                os.chmod(str(temporary_file), 0o600)
                json.dump(records, archive_file, ensure_ascii=False, indent=2)
                archive_file.flush()
                os.fsync(archive_file.fileno())
            os.replace(str(temporary_file), str(YEAR_MENU_ARCHIVE_FILE))
            YEAR_MENU_CACHE[cache_key] = {
                "fetchedAt": time.monotonic(),
                "records": records,
            }

    dishes = {}
    upcoming_entrees = {}
    for record in records:
        served_date = record.get("date", "")
        if record.get("schoolYear") != school_year:
            continue
        name = record["name"]
        category_name = record["category"]
        if served_date <= date.isoformat():
            target = dishes
        elif (
            served_date.startswith(date.strftime("%Y-%m"))
            and category_name.upper() == "ENTREES"
        ):
            target = upcoming_entrees
        else:
            continue
        key = name.casefold()
        dish = target.setdefault(key, {
            "name": name,
            "category": category_name,
            "categoryType": "ENTREES" if category_name.upper() == "ENTREES" else "SIDES",
            "imageId": valid_image_id(record.get("imageId")),
            "servingDates": set(),
        })
        if not dish["imageId"]:
            dish["imageId"] = valid_image_id(record.get("imageId"))
        dish["servingDates"].add(served_date)

    upcoming_entrees = {
        name: dish for name, dish in upcoming_entrees.items()
        if name not in dishes
    }

    def serialize_dishes(items, is_upcoming=False):
        return [
            {
                "name": dish["name"],
                "category": dish["category"],
                "categoryType": dish["categoryType"],
                "imageId": dish["imageId"],
                "servingCount": len(dish["servingDates"]),
                "isUpcoming": is_upcoming,
            }
            for dish in sorted(
                items.values(),
                key=lambda item: (item["categoryType"] != "ENTREES", item["name"].casefold()),
            )
        ]

    return serialize_dishes(dishes), serialize_dishes(upcoming_entrees, is_upcoming=True)


def get_menu(date):
    if not valid_school_date(date):
        return 400, {"error": "Please provide a valid date in YYYY-MM-DD format."}

    school_date = datetime.strptime(date, "%Y-%m-%d").date()
    year_items, upcoming_entrees = fetch_year_menu(school_date)
    formatted_date = api_date(date)
    common_query = urlencode({
        "schoolid": SCHOOLCAFE_SCHOOL_ID,
        "startdate": formatted_date,
        "enddate": formatted_date,
    })
    meal_types = request_schoolcafe(
        "{}/GetMealType?{}".format(SCHOOLCAFE_API, common_query)
    )
    lunch_available = isinstance(meal_types, list) and any(
        (meal.get("MealTypeDescription") or "").lower() == "lunch"
        for meal in meal_types
    )
    if not lunch_available:
        return 200, {
            "date": date,
            "items": [],
            "yearItems": year_items,
            "upcomingEntrees": upcoming_entrees,
            "message": "No lunch menu is published for this date. Check SchoolCafe for updates.",
            "yearMenuNote": (
                "Rankings include dishes in SchoolCafe menus available to this site, "
                "not a complete school-year history; older menus may be unavailable."
            ),
        }

    line_query = "{}&{}".format(common_query, urlencode({"mealtype": "Lunch"}))
    service_lines = request_schoolcafe(
        "{}/GetServiceLine?{}".format(SCHOOLCAFE_API, line_query)
    )
    serving_line = None
    if isinstance(service_lines, list):
        serving_line = next(
            (line.get("ServingLineDescription") for line in service_lines
             if isinstance(line, dict) and line.get("ServingLineDescription")),
            None,
        )
    if not serving_line:
        return 200, {
            "date": date,
            "items": [],
            "yearItems": year_items,
            "upcomingEntrees": upcoming_entrees,
            "message": "No lunch menu is published for this date. Check SchoolCafe for updates.",
            "yearMenuNote": (
                "Rankings include dishes in SchoolCafe menus available to this site, "
                "not a complete school-year history; older menus may be unavailable."
            ),
        }

    menu_query = urlencode({
        "SchoolId": SCHOOLCAFE_SCHOOL_ID,
        "ServingDate": formatted_date,
        "ServingLine": serving_line,
        "MealType": "Lunch",
    })
    menu = request_schoolcafe(
        "{}/CalendarView/GetDailyMenuitems?{}".format(SCHOOLCAFE_API, menu_query)
    )
    items = []
    for category in CATEGORY_ORDER:
        category_items = menu.get(category, [])
        if not isinstance(category_items, list):
            continue
        for item in category_items:
            name = item.get("MenuItemDescription")
            if isinstance(name, str) and name.strip():
                items.append({
                    "name": name.strip(),
                    "category": category,
                    "categoryType": "ENTREES" if category == "ENTREES" else "SIDES",
                    "imageId": valid_image_id(item.get("PEMenuItemId")),
                    "servingDate": item.get("ServingDate"),
                })
    return 200, {
        "date": date,
        "items": [
            item for item in items
            if not (
                item["categoryType"] == "ENTREES"
                and EVERGREEN_ENTREE_PATTERN.search(item["name"])
            )
        ],
        "yearItems": year_items,
        "upcomingEntrees": upcoming_entrees,
        "yearMenuNote": (
            "Rankings include dishes in SchoolCafe menus available to this site, "
            "not a complete school-year history; older menus may be unavailable."
        ),
    }


def load_votes():
    try:
        with RATINGS_FILE.open("r", encoding="utf-8") as ratings_file:
            votes = json.load(ratings_file)
    except FileNotFoundError:
        return []
    if not isinstance(votes, list):
        raise ValueError("Ratings file must contain an array.")
    return votes


def summarize_ratings(votes, voter_id=None):
    grouped = {}
    for vote in votes:
        key = vote["dish"].strip().lower()
        if key not in grouped:
            grouped[key] = {
                "dish": vote["dish"],
                "category": vote.get("category", "OTHER"),
                "categoryType": vote.get(
                    "categoryType",
                    "ENTREES" if vote.get("category", "").upper() == "ENTREES" else "SIDES",
                ),
                "total": 0,
                "count": 0,
                "suggestions": [],
                "myStars": None,
                "mySuggestion": "",
            }
        group = grouped[key]
        group["total"] += vote["stars"]
        group["count"] += 1
        if vote["suggestion"] and len(group["suggestions"]) < 10:
            group["suggestions"].append(vote["suggestion"])
        if voter_id and vote["voterId"] == voter_id:
            group["myStars"] = vote["stars"]
            group["mySuggestion"] = vote["suggestion"]

    ratings = []
    for group in grouped.values():
        total = group.pop("total")
        group["average"] = total / group["count"]
        ratings.append(group)
    return sorted(
        ratings,
        key=lambda rating: (-rating["average"], -rating["count"], rating["dish"].lower()),
    )


class LunchrankHandler(BaseHTTPRequestHandler):
    def send_json(self, status, value):
        payload = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(payload)

    def send_image(self, content_type, image_data):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(image_data)))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(image_data)

    def do_GET(self):
        request = urlparse(self.path)
        if request.path == "/api/food-image":
            image_id = parse_qs(request.query).get("itemId", [None])[0]
            image_id = valid_image_id(image_id)
            if not image_id:
                self.send_json(400, {"error": "A valid menu item image ID is required."})
                return
            try:
                content_type, image_data = get_thumbnail(image_id)
                self.send_image(content_type, image_data)
            except Exception as error:
                print("Could not load a SchoolCafe food thumbnail: {}".format(error), flush=True)
                self.send_json(502, {"error": "The food thumbnail is temporarily unavailable."})
            return

        if request.path == "/api/menu":
            date = parse_qs(request.query).get("date", [None])[0]
            try:
                status, result = get_menu(date)
                self.send_json(status, result)
            except Exception as error:
                print("Could not load the SchoolCafe lunch menu: {}".format(error), flush=True)
                self.send_json(502, {
                    "error": "The official SchoolCafe menu is temporarily unavailable. Please try again later."
                })
            return

        if request.path == "/api/ratings":
            voter_id = parse_qs(request.query).get("voterId", [None])[0]
            if voter_id and not VOTER_ID_PATTERN.fullmatch(voter_id):
                self.send_json(400, {"error": "The anonymous browser ID is invalid."})
                return
            with RATINGS_LOCK:
                try:
                    ratings = summarize_ratings(load_votes(), voter_id)
                except Exception as error:
                    print("Could not load saved lunch ratings: {}".format(error), flush=True)
                    self.send_json(500, {"error": "Saved ratings could not be loaded."})
                    return
            self.send_json(200, {"ratings": ratings})
            return

        static_file = STATIC_FILES.get(request.path)
        if static_file:
            file_name, content_type = static_file
            try:
                content = (ROOT / file_name).read_bytes()
            except OSError as error:
                print("Could not serve {}: {}".format(file_name, error), flush=True)
                self.send_error(500, "The page could not be loaded.")
                return
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
            self.end_headers()
            self.wfile.write(content)
            return

        self.send_error(404, "Not found")

    def do_POST(self):
        if urlparse(self.path).path != "/api/ratings":
            self.send_error(404, "Not found")
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "Please submit a valid review."})
            return
        if content_length <= 0 or content_length > 10_000:
            self.send_json(400, {"error": "Review must be between 1 and 10,000 bytes."})
            return
        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("Review must be an object.")
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            self.send_json(400, {"error": "Please submit a valid review."})
            return

        voter_id = payload.get("voterId")
        dish = payload.get("dish", "").strip() if isinstance(payload.get("dish"), str) else ""
        stars = payload.get("stars")
        suggestion = payload.get("suggestion", "")
        if not isinstance(suggestion, str):
            suggestion = ""
        suggestion = suggestion.strip()
        category = payload.get("category", "OTHER")
        category_type = payload.get("categoryType")
        if not isinstance(voter_id, str) or not VOTER_ID_PATTERN.fullmatch(voter_id):
            self.send_json(400, {"error": "A valid anonymous browser ID is required."})
            return
        if (
            not dish
            or len(dish) > 120
            or not isinstance(stars, (int, float))
            or isinstance(stars, bool)
            or not math.isfinite(stars)
            or stars * 2 % 1 != 0
            or stars < 0.5
            or stars > 5
        ):
            self.send_json(400, {"error": "Choose a dish and a rating from 0.5 to 5 stars, in half-star increments."})
            return
        if len(suggestion) > 280:
            self.send_json(400, {"error": "Suggestions must be 280 characters or fewer."})
            return
        if not isinstance(category, str) or not re.fullmatch(r"[A-Za-z ]{1,32}", category):
            self.send_json(400, {"error": "Choose an entree or side from the menu."})
            return
        if category_type not in ("ENTREES", "SIDES"):
            category_type = "ENTREES" if category.upper() == "ENTREES" else "SIDES"

        with RATINGS_LOCK:
            try:
                votes = load_votes()
                dish_key = dish.lower()
                existing = next(
                    (
                        vote for vote in votes
                        if vote["voterId"] == voter_id and vote["dish"].lower() == dish_key
                    ),
                    None,
                )
                vote = {
                    "voterId": voter_id,
                    "dish": dish,
                    "category": category,
                    "categoryType": category_type,
                    "stars": stars,
                    "suggestion": suggestion,
                    "updatedAt": datetime.utcnow().isoformat() + "Z",
                }
                if existing:
                    existing.update(vote)
                else:
                    votes.append(vote)

                RATINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
                temporary_file = RATINGS_FILE.with_suffix(".json.tmp")
                with temporary_file.open("w", encoding="utf-8") as ratings_file:
                    os.chmod(str(temporary_file), 0o600)
                    json.dump(votes, ratings_file, ensure_ascii=False, indent=2)
                    ratings_file.flush()
                    os.fsync(ratings_file.fileno())
                os.replace(str(temporary_file), str(RATINGS_FILE))
            except Exception as error:
                print("Could not save lunch rating: {}".format(error), flush=True)
                self.send_json(500, {"error": "Your rating could not be saved. Please try again."})
                return
        self.send_json(200, {"ratings": summarize_ratings(votes, voter_id)})

    def log_message(self, format_string, *args):
        print("{} - {}".format(self.address_string(), format_string % args), flush=True)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), LunchrankHandler)
    print("Lunchrank is running at http://localhost:{}".format(PORT), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Lunchrank.", flush=True)
        server.server_close()
