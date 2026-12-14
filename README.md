<p align="center">
  <img src="public/app-icon.png" alt="Kaona Files" width="112" height="112">
</p>

<h1 align="center">Kaona Files</h1>

<p align="center">
  Lire, signer, annoter, convertir et alléger vos PDF, EPUB et fichiers Markdown, sans rien envoyer en ligne.
</p>

<p align="center">
  <img alt="Windows | macOS | Linux" src="https://img.shields.io/badge/ordinateur-Windows%20%7C%20macOS%20%7C%20Linux-2b2b2b?style=flat-square">
  <img alt="iOS | Android" src="https://img.shields.io/badge/mobile-iOS%20%7C%20Android-2b2b2b?style=flat-square">
  <img alt="Chrome | Brave | Firefox" src="https://img.shields.io/badge/extension-Chrome%20%7C%20Brave%20%7C%20Firefox-2b2b2b?style=flat-square">
  <img alt="Electron + React" src="https://img.shields.io/badge/stack-Electron%20%2B%20React-2b2b2b?style=flat-square">
  <a href="LICENSE.md"><img alt="Licence FSL-1.1-ALv2" src="https://img.shields.io/badge/licence-FSL--1.1--ALv2-2b2b2b?style=flat-square"></a>
</p>

<p align="center">
  <img src="docs/screenshots/editor.webp" alt="Un contrat de démonstration ouvert dans l'éditeur, avec les pages à gauche et le panneau de signature à droite" width="100%">
</p>

| Accueil : ouvrir, fusionner, scanner | OCR et export Markdown |
| --- | --- |
| ![Écran d'accueil avec les outils rapides](docs/screenshots/home.webp) | ![Outil d'OCR et d'export en Markdown, texte brut ou JSON](docs/screenshots/markdown.webp) |
| **Compression des PDF, photos et vidéos** | |
| ![Compresseur de PDF, photos et vidéos](docs/screenshots/compress.webp) | |

<sub>Captures prises avec des données de démonstration.</sub>

---

## Fonctions

- **Lire** des PDF, des livres EPUB et des fichiers Markdown, en continu, page à page ou en livre ouvert.
- **Signer** à la main, au clavier ou depuis une photo, et signer un PDF avec un certificat (PAdES).
- **Annoter et éditer** : texte, tampons, surlignage, caviardage, pages à cloner, tourner, fusionner ou découper.
- **Reconnaître le texte** d'un scan (OCR en français et en anglais) et l'exporter en Markdown, texte ou JSON.
- **Alléger** les PDF, les photos et les vidéos, en retirant la position GPS et les métadonnées.
- **Ranger ses fichiers** sur ordinateur : explorateur, recherche par nom, doublons, renommage par lot, place occupée sur le disque.
- **Tout garder sur l'appareil** : aucun document n'est envoyé à un serveur.

## Installer

Les versions publiées sont sur **[kaona.lucasmoreau.fr/kaona-files](https://kaona.lucasmoreau.fr/kaona-files)**.

### Compiler depuis le code

1. Installez [Node.js](https://nodejs.org) 22 ou plus récent, puis récupérez le code :
   ```bash
   git clone https://github.com/kaonaya-studio/kaona-files.git
   cd kaona-files
   ```
2. Installez les dépendances : `npm ci`
3. Lancez l'appli de bureau : `npm run electron:dev`

## Développement

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Version web, rechargée à chaque modification |
| `npm run electron:dev` | Appli de bureau en développement |
| `npm test` | Tests |
| `npm run build` | Vérification des types et build de production |
| `npm run dist:win` · `dist:mac` · `dist:linux` | Installeurs de bureau |
| `npm run dist:extension` | Extension de navigateur |
| `npm run mobile:sync` | Projets iOS et Android (Capacitor) |

Avant de commiter, un crochet facultatif lance gitleaks sur ce qui est indexé : `sh scripts/gitleaks-pre-commit.sh --install` (la CI fait le même contrôle de toute façon).

## Licence

Kaona Files est publié sous la **Functional Source License 1.1, avec Apache 2.0 comme licence future** (`FSL-1.1-ALv2`, voir [LICENSE.md](LICENSE.md)). Vous pouvez lire, compiler, modifier et utiliser le code, chez vous comme au travail, mais pas pour un produit ou un service concurrent. Deux ans après sa publication, chaque version passe sous Apache 2.0.
Le code d'autrui inclus dans le dépôt garde sa licence : voir [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
Le nom et le logo « Kaona » ne sont pas couverts par cette licence.

Signaler une faille : [SECURITY.md](SECURITY.md). Contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).

---

## English

**Kaona Files** reads, signs, annotates, converts and compresses PDF, EPUB and Markdown files, entirely on your device. It runs on Windows, macOS, Linux, iOS, Android and as a browser extension (Chrome, Brave, Firefox).

- Read PDF, EPUB and Markdown; sign by hand, by keyboard or with a certificate (PAdES).
- Annotate, redact, and reorder, merge or split pages.
- OCR scans (French and English) and export to Markdown, text or JSON.
- Compress PDFs, photos and videos, and strip location and metadata.
- Manage files on desktop: explorer, name search, duplicates, batch rename, disk usage.

Downloads: [kaona.lucasmoreau.fr/kaona-files](https://kaona.lucasmoreau.fr/kaona-files). To build from source: `npm ci`, then `npm run electron:dev`.

Licensed under the Functional Source License 1.1, Apache 2.0 Future License (`FSL-1.1-ALv2`). Third-party files keep their own licenses ([THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). The Kaona name and logo are not licensed.
