# Genshin Team Builder
Double-click `start.bat` (needs Python). It opens http://localhost:8137 in your browser. Close the window to stop.

- Teams, favorites and owned characters are saved in `save.json`, so every browser on this PC shows the same ones.
- A UID only shares your in-game showcase. For your full roster, use "Add all my characters": tap the ones you own, or import a scan file in the GOOD format.
- `tools/curated.txt` holds the hand-written advice: roles, sets, main stats, ER goals and partners. Edit it, then run `python tools/build_data.py`.
- `tools/weapons.txt` holds each character's best and free weapon.
- `tools/rotations.txt` holds each character's button order for the Rotation list. Same steps to change it.
- Spiral Abyss and Stygian Onslaught lineups follow the live game patch by themselves (checked every few hours).
- New characters show up by themselves with basic advice (`newdata.py`). To write their full advice, follow `tools/UPDATE.md`.

Data: Project Yatta (game text and stats), Nanoka (endgame rotations), Enka.Network (UID import, art). Not affiliated with HoYoverse.
