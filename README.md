# Court Card

Paste the daily tennis sign-up note from the group chat and get a reservation graphic. The graphic is a grid of courts × hours:

- **Court cell:** 6 circles, one per member spot. A solid circle is reserved and a blank circle is available. A grey `–` means the court isn't booked that hour.
- **สำรอง ("reserve") cell:** 4 red circles, one filled per member left over in that hour after every booked court is full. Anyone beyond 4 shows as a +N badge in the corner.

The card's header is `สมาชิก<day>` ("members <day>"), and the subtitle shows when the card was rendered, in Thai with the Buddhist year.

The card updates as you type. The view switch at the card's top-right toggles between two layouts, and the page remembers the last one used:

- **Court** (the default): courts across the top, one row per hour.
- **Time**: hours across the top, one row per court.

**Rain** marks the whole day called off. The card shows a งดเล่น ฝนตก ("no play, rain") banner over a dimmed grid; press it again to undo.

Under each hour is the weather forecast for the courts: the temperature and a small icon (sun, cloud, rain or storm), from the [Thai Meteorological Department](https://data.tmd.go.th/nwpapi/), for the day named in the note. TMD forecasts only today through 2 days ahead, so a note further out has no forecast. Tap any hour to hide or show the forecast; the page remembers the choice.

**Clear** empties both boxes; the × in a box's corner empties just that box.

**Share** turns the card into an image. On a phone it opens the share sheet so you can send it straight to the chat; on a computer it downloads the file.

Everything runs in the browser, with no build step. The only backend is a small PHP proxy for the forecast.

**Live:** https://diewland.github.io/court-card/

## Note format

```
ลงชื่อสมาชิกเล่น วันพฤหัส        ← title; the day name goes in the card header
1 Alice   17.00-20.00
2 Bob18.00-20.00                 ← a space before the time is optional
3 Carol 18-20                    ← hours only is fine, and so is "18 ถึง 20"
4 Dave   18:00-20:00 เพิ่มเวลา    ← free text after the time is ignored
5.Eve    17.00-18.00,19.00-20.00 ← skip a middle hour on one line…
6. Frank 17.00-18.00
         19.00-20.00             ← …or put the second time on the next line
7                                ← a number with no name is an open slot
—สมาชิกเต็ม—                      ← skipped
คอร์ท 3  16.00-17.00
         18.00-20.00             ← the same court booked twice
คอร์ท 2  17.00-20.00
**รอบ17.00 เล่น 4 ออก 4          ← lines starting with ** are comments
```

- If the reserve list comes as a separate message, paste it into the small box under the note (วางรายชื่อสำรอง). It's read as more lines of the same note, so the same format applies.
- Anything above the `ลงชื่อสมาชิกเล่น` line is ignored, so it's fine to paste extra chat along with the note.
- A court line can start with `คอร์ท`, `คอร์ด`, the typo `คนร์ท`, `สนาม`, or `court`.
- Times can be written `17.00`, `17:00` or `17`.
- The running number in front of a name can be left out (`Kim 18.00-19.00`).
- Players fill the courts booked in each hour in court-number order, 6 per court. A player is counted only in the hours they signed up for.
- Any line that can't be read is listed under the card, so a change in the note's format shows up there.

## Development

The site lives in `docs/` (`index.html`, `app.js`, `style.css`) and is served by GitHub Pages: Settings → Pages → Deploy from a branch → `master`, folder `/docs`.

The forecast comes through a small PHP proxy, `server/tmd.php`, because TMD needs a secret token and its CORS headers block browsers. To host it, copy `server/tmd-config.sample.php` to `tmd-config.php`, paste your TMD NWP API token, upload both files to one folder on an HTTPS PHP server (with curl), and set `WX_URL` in `docs/app.js` to the script's URL (now `https://diewland.com/apis/tmd/`). `tmd-config.php` is gitignored; never commit it. The script sends no `Access-Control-Allow-Origin` header of its own, because diewland.com already adds `*` and browsers reject two values; on a host that doesn't, uncomment the line in `tmd.php`. It caches the forecast for 2 hours to stay inside TMD's datapoint quota. It defaults to the courts' location; add `?lat=…&lon=…` to the URL for another spot.

Run it locally:

```sh
python3 -m http.server -d docs 8000
# open http://localhost:8000
```

Run the tests (Node, no dependencies). Each sample note in `tests/notes/` is rendered in both views and compared with its expected grid:

```sh
node tests/run.js                              # all cases
node tests/run.js sunday-court-continuation    # one case
```

See [CLAUDE.md](CLAUDE.md) for the parsing and grid rules.

## Weather data

The forecast is from the Thai Meteorological Department (กรมอุตุนิยมวิทยา) [NWP API](https://data.tmd.go.th/nwpapi/): the hourly temperature (`tc`) and weather condition (`cond`) at the courts, Wachirabenchathat Park, Bangkok (13.8145, 100.557).
