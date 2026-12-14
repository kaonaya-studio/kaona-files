# Code et ressources d'autrui / Third-party notices

La licence FSL-1.1-ALv2 ([LICENSE.md](LICENSE.md)) couvre seulement le code de Kaona Files. Les fichiers ci-dessous, copiés dans le dépôt, gardent leur propre licence.
The FSL-1.1-ALv2 license covers Kaona Files' own code only. The files below keep their own licenses.

| Fichiers / Files | Origine / Origin | Licence / License |
| --- | --- | --- |
| `public/tesseract/` (moteur OCR, worker, `lang-data/*.traineddata.gz`) | tesseract.js, tesseract.js-core, tessdata | Apache 2.0 — [licenses/tesseract/](licenses/tesseract/) |
| `public/cmaps/` | pdf.js (CMaps d'Adobe) | BSD 3 clauses — [licenses/pdfjs-cmaps/LICENSE](licenses/pdfjs-cmaps/LICENSE) |
| `public/inter-latin*.woff2` | Inter | SIL OFL 1.1 — [public/OFL.txt](public/OFL.txt) |
| `public/fonts/` : Alex Brush, Allura, Caveat, Dancing Script, Great Vibes, JetBrains Mono, Parisienne, Pinyon Script, Playfair Display, Sacramento | Google Fonts | SIL OFL 1.1 — [licenses/fonts/OFL-1.1.txt](licenses/fonts/OFL-1.1.txt), copyrights : [licenses/fonts/COPYRIGHTS.txt](licenses/fonts/COPYRIGHTS.txt) |
| `public/fonts/` : Homemade Apple, Satisfy | Google Fonts | Apache 2.0 — [licenses/fonts/Apache-2.0.txt](licenses/fonts/Apache-2.0.txt), copyrights : [licenses/fonts/COPYRIGHTS.txt](licenses/fonts/COPYRIGHTS.txt) |
| `electron/vendor/nacl-fast.min.js` | TweetNaCl.js 1.0.3 | Domaine public / Unlicense — [electron/vendor/README.md](electron/vendor/README.md) |
| `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/` | Gradle Wrapper | Apache 2.0 |
| FFmpeg (téléchargé au moment du build, absent du dépôt / downloaded at build time, not in the repository) | FFmpeg, variante LGPL sans partie GPL | LGPL v3 — [licenses/ffmpeg/](licenses/ffmpeg/) |

Ce fichier et les dossiers `licenses/fonts/`, `licenses/tesseract/` et `licenses/pdfjs-cmaps/` sont copiés à la racine de chaque build web (`dist/`), donc dans l'extension navigateur et dans les applis iOS et Android ; le texte de licence d'Inter y est `OFL.txt`. L'application de bureau les embarque aussi.
This file and the `licenses/fonts/`, `licenses/tesseract/` and `licenses/pdfjs-cmaps/` folders are copied to the root of every web build (`dist/`), so into the browser extension and the iOS and Android apps; Inter's licence text is `OFL.txt` there. The desktop app ships them too.

Les dépendances npm (`package.json`) sont installées par `npm ci` et gardent leur licence ; aucune n'est sous GPL seule (jszip et node-forge sont sous double licence, MIT ou BSD au choix).
npm dependencies keep their own licenses; none is GPL-only (jszip and node-forge are dual-licensed).
