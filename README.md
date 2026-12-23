# Bay Seeker

A phone-first map for playing transit hide and seek around the Bay Area. Static files, no build step.

- **Ask**: try a question and see how each answer would split the map before asking it. Asked questions can be paused, edited or removed.
- **Cards**: the hider deck in our own words, with effects and costs for the game size, and your own hand to track. The hand stays on your phone and is never in a shared link.
- **Lines**: every line and stop for 32 Bay Area operators.
- **Places**: aquariums, zoos and so on from OpenStreetMap, or Google's results if you add your own key (places under 5 reviews left out). Switch off any that should not count.
- **Game**: the game map, sharing, light or dark colors, and an optional Google key.

## Set up a game

Open the site with `?admin` on the end. Choose counties, cities, a drawn area or the whole Bay Area, then the size and the lines the hider can use. "Copy invite link" gives a link that sets up a friend's phone. Admin only hides the controls; it is not a password.

## Google Maps key (optional)

The app works without one, using OpenStreetMap. Anyone can paste their own key to get Google's map and place searches on their phone:

1. In the [Google Cloud console](https://console.cloud.google.com/), make a project with billing on.
2. Enable **Maps JavaScript API** and **Places API (New)**.
3. Create an API key. Restrict it to your site's address (Websites) and to those two APIs, and set a daily quota on each.
4. Paste it under Game. It is saved on that phone only, and links never include it.

The key is never stored in this repository. Place searches use Google's review counts, which bill at the Text Search Enterprise rate after the monthly free calls. One search takes 1 to 3 calls, or up to 24 for things like parks.

Google does not promise that its API and its app return the same list. "Compare in Google Maps" opens the same search in Google Maps to check.

## Pictures

`js/art.js` holds original drawings made for this project. Each is scenery, which may run off the edge, plus a subject, which keeps a margin.

## Data

    python tools/build_transit.py          # all operators, or name some: bart muni
    python tools/build_places.py           # OpenStreetMap places and Census borders
    node tools/test_geo.mjs                # checks the elimination geometry

`tools/test_app.html`, opened from a local server, clicks through the whole app.

A GitHub Action refreshes all of it every Monday. ACE is an archived 2024 schedule. Operators whose feed needs a 511.org key come from Caltrans's statewide dataset, which has no stop order, so their stops are listed along the line's longest route.

Not covered as map questions: coastline, sea level, body of water, station name length, street. Use Custom area for those.

Run it locally with `python -m http.server`. `tools/phone.html` shows it at phone size.

Transit data belongs to its agencies; Muni's carries the notice shown in the app. Places © OpenStreetMap contributors (ODbL). Libraries: MapLibre GL JS (BSD), deck.gl (MIT), polygon-clipping (MIT). Font: Overpass (OFL). A fan project, not affiliated with Jet Lag: The Game.
