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
| Capacitor 8 (`@capacitor/core` dans le code web ; `@capacitor/android` et `capacitor-swift-pm` compilés dans les applis Android et iOS / in the web code, and built into the Android and iOS apps) | Capacitor (Drifty Co.) | MIT — [licenses/capacitor/LICENSE](licenses/capacitor/LICENSE) |
| Apache Cordova (couche de compatibilité de Capacitor, applis Android et iOS / Capacitor's compatibility layer, Android and iOS apps) | The Apache Software Foundation | Apache 2.0 — [licenses/capacitor/Apache-2.0.txt](licenses/capacitor/Apache-2.0.txt), notice : [licenses/capacitor/NOTICE-Apache-Cordova.txt](licenses/capacitor/NOTICE-Apache-Cordova.txt) |
| Bibliothèques Android de Google (AndroidX, Media3) / Google's Android libraries | Google | Apache 2.0 — [licenses/capacitor/Apache-2.0.txt](licenses/capacitor/Apache-2.0.txt) |
| ML Kit Document Scanner (`play-services-mlkit-document-scanner`, appli Android) | Google | Conditions de Google, hors licence de Kaona Files / Google's terms, not covered by Kaona Files' license |
| `electron/vendor/nacl-fast.min.js` | TweetNaCl.js 1.0.3 | Domaine public / Unlicense — [electron/vendor/README.md](electron/vendor/README.md) |
| `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/` | Gradle Wrapper | Apache 2.0 |
| FFmpeg (téléchargé au moment du build, absent du dépôt / downloaded at build time, not in the repository) | FFmpeg, variante LGPL sans partie GPL | LGPL v3 — [licenses/ffmpeg/](licenses/ffmpeg/) |

Ce fichier, `LICENSE.md` et les dossiers `licenses/fonts/`, `licenses/tesseract/`, `licenses/pdfjs-cmaps/` et `licenses/capacitor/` sont copiés à la racine de chaque build web (`dist/`, liste dans `scripts/web-notices.mjs`), donc dans l'extension navigateur (contrôlé par `npm run dist:extension`) et dans les applis iOS et Android ; le texte de licence d'Inter y est `OFL.txt`. L'application de bureau les embarque aussi.
This file, `LICENSE.md` and the `licenses/fonts/`, `licenses/tesseract/`, `licenses/pdfjs-cmaps/` and `licenses/capacitor/` folders are copied to the root of every web build (`dist/`, listed in `scripts/web-notices.mjs`), so into the browser extension (checked by `npm run dist:extension`) and the iOS and Android apps; Inter's licence text is `OFL.txt` there. The desktop app ships them too.

Les dépendances npm (`package.json`) sont installées par `npm ci` et gardent leur licence ; aucune n'est sous GPL seule (jszip et node-forge sont sous double licence, MIT ou BSD au choix). Chaque build web écrit `licenses/npm/THIRD-PARTY-npm.txt` dans `dist/` (`scripts/npm-licenses.mjs`) : la liste des paquets npm compilés dans le bundle et leurs textes de licence, repris tels quels de `node_modules` ; les bibliothèques regroupées dans jszip, fontkit et le worker de pdf.js y figurent aussi, avec les textes gardés dans `vendor/npm-licenses/` (table `embedded.json` : versions et provenance). Il part avec l'extension, les applis iOS et Android et l'application de bureau.
npm dependencies keep their own licenses; none is GPL-only (jszip and node-forge are dual-licensed). Every web build writes `licenses/npm/THIRD-PARTY-npm.txt` into `dist/` (`scripts/npm-licenses.mjs`): the npm packages compiled into the bundle and their licence texts, copied word for word from `node_modules`; the libraries built into jszip, fontkit and the pdf.js worker are listed too, with the texts kept in `vendor/npm-licenses/` (`embedded.json`: versions and origin). It ships with the extension, the iOS and Android apps and the desktop app.
