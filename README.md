# Lunchrank

A student lunch-rating site for Waukee High School. The current daily lunch menu and the available school-year menu history are retrieved from Waukee Community School District's public SchoolCafe menu feed. Ratings and optional suggestions are anonymous and shared by this running instance. Ratings use half-star increments; each browser can submit one review per dish and edit that review later.

Food thumbnails come from SchoolCafe's public menu-item image service and are cached in the browser and server. If no thumbnail is available, the dish keeps its category illustration.

The manually added hot dog and cheeseburger photos are illustrative: “Hot Dogs on a Bun” by TheBusyBrain, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), via [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hot_Dogs_on_a_Bun.jpg); “Cheeseburger” by the National Institutes of Health, public domain, via [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cheeseburger.jpg). The Wild Mike’s pizza entry uses a representative personal cheese-pizza photo by Famartin, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), via [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2022-02-07_08_50_53_A_DiGiorno_stuffed_cheese_four-cheese_personal_pizza_after_heating_in_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg); it is not the Wild Mike’s product photo.

The entree and side leaderboards are separate. Entree rankings include dishes found in available menus (including Uncrustables), current-month upcoming entrees, and student-requested hot dogs and cheeseburgers. Diced ham is excluded from entree rankings. The daily menu hides recurring Uncrustable options. The district's menu page links elementary menu PDFs and directs secondary-school families to SchoolCafe; no separate Waukee High archive was found. The SchoolCafe feed currently provides December 2026 menus, while requests for August through November returned no menu records. The catalog is therefore incomplete for the school year, and students can search for and rate missing dishes.

## Run locally

Requires Python 3.9 or later.

```sh
python3 server.py
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use another port.

## Data and privacy

- The menu feed is provided by SchoolCafe for Waukee Community School District. The district's menu page is [waukeeschools.org/resources/menus](https://www.waukeeschools.org/resources/menus/).
- Ratings are saved in `data/ratings.json` on the server and persist across restarts. Deployments need writable disk storage; an ephemeral hosting filesystem will not retain ratings.
- Published monthly menus are archived in `data/school-year-menus.json` so the menu catalog can retain dishes when SchoolCafe rotates its live menu. The archive is not a complete school-year history: older menus not exposed by SchoolCafe cannot be recovered automatically.
- The site does not ask for a student name or school login. It stores a randomly generated browser ID to let a student edit their rating for a dish. Ratings are one per dish per browser.
- Optional suggestions are visible to other users. Students should not include personal information.
