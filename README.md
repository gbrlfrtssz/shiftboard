# SHIFTBOARD

Unofficial shift coordination board for the Harvest team (giveaways, pick ups and swaps).

**Not affiliated with or operated by The Star Entertainment Group.** All shift changes need supervisor approval. A shift arrangement is NOT official until your supervisor has explicitly approved your SMS request.

Open the board: https://gbrlfrtssz.github.io/shiftboard/

## Files

- `index.html`: the web app (what GitHub Pages serves)
- `Code.gs`: the Google Apps Script backend (lives in the SHIFTBOARD Data spreadsheet)
- `GUIA-DE-CONFIGURACAO.md`: setup guide (Portuguese)
- `src/`: source. `core.js` holds all the rules and is shared by the app and the backend; `app.html` is the interface; `backend.gs.js` is the Google Sheets layer
- `test/`: logic tests (`node test/core.test.js`), backend test with a mock sheet (`node test/gs.test.js`) and a browser test (`python3 test/ui.py`)
- `build.py`: rebuilds `dist/index.html` and `dist/Code.gs` from `src/`. Copy them to the root after building
