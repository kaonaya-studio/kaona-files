# Sécurité

## Signaler une faille

Écrivez à **contact@lucasmoreau.fr**, avec « Kaona Files — sécurité » dans l'objet. Merci de ne pas ouvrir d'issue publique pour une faille.

Pour que je puisse la reproduire, indiquez :
- la version de Kaona Files et la plateforme (Windows, macOS, Linux, iOS, Android ou extension de navigateur) ;
- les étapes, et ce qu'un attaquant obtient ;
- si possible, une preuve de concept.

Je réponds sous 7 jours. Je vous dis ce que je corrige et quand, et je vous cite dans les notes de version si vous le souhaitez.

## Versions suivies

Seule la dernière version publiée reçoit des correctifs. Sur ordinateur, Kaona Files se met à jour tout seul : le manifeste de mise à jour est signé (Ed25519) et la clé publique est intégrée à l'application.

## Ce que l'explorateur de fichiers peut atteindre

Sur ordinateur, la page ne peut lister et ouvrir que des fichiers sous ces racines : le dossier personnel, les dossiers connus (Documents, Images, Musique…), les dossiers ajoutés par la boîte de dialogue du système et les lecteurs autorisés. Un lecteur est autorisé une fois, dans une boîte de dialogue native à laquelle la page ne peut pas répondre, et ce choix reste sur l'ordinateur (`library-drives.json` dans les données de l'application ; supprimez le fichier pour qu'on vous redemande). La mise à la corbeille et la réécriture de fichiers sont confirmées dans une boîte de dialogue native qui nomme les dossiers concernés.

---

# Security

To report a vulnerability, email **contact@lucasmoreau.fr** with "Kaona Files — security" in the subject. Please do not open a public issue. Include the version, the platform, the steps and the impact. You will get an answer within 7 days. Only the latest release is supported.

On desktop, the page can only reach files under the home folder, the known folders, folders picked in the system dialog and drives you allowed in a native dialog. Moving files to the Recycle Bin and rewriting them is confirmed in a native dialog.
