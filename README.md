# Cimaise

Les expositions parisiennes, en cours et à venir, dans une appli web installable.

- **Données** : « Que faire à Paris » (Ville de Paris) et OpenAgenda, lues en direct par le téléphone. Aucune clé, aucun serveur, aucune mise à jour manuelle.
- **Ma liste** : enregistrée uniquement dans le navigateur de l'appareil.
- **Hors ligne** : les dernières données chargées restent consultables.

## Mise en ligne

GitHub Pages : Settings > Pages > Deploy from a branch > `main` / `(root)`.
Sur Android : ouvrir l'adresse dans Chrome, puis menu > Installer l'application.

## Fichiers

- `data.js` : sources, nettoyage, tri expos / ateliers, dédoublonnage
- `app.js` : écrans (accueil, carte, calendrier, liste), filtres, fiche
- `sw.js` : fonctionnement hors ligne
- `vendor/` : Leaflet et la police Familjen Grotesk, avec leurs licences

Fond de carte © OpenStreetMap.

## Cimaise Lyon

Le dossier `lyon/` contient une version indépendante pour Lyon et ses environs : https://thomasg84.github.io/cimaise/lyon/

- `lyon/expos.json` : liste (titres, dates, lieux, liens), relevée au départ sur Visiter Lyon et les sites des lieux.
- `lyon/maj.py` : chaque jeudi, relit l'agenda de la Ville de Lyon, le musée des Confluences et le macLYON (`.github/workflows/lyon.yml`).
- `lyon/verifier.py` : contrôle la liste avant chaque publication.
- DATAtourisme (data.gouv.fr) complète cette liste en direct dans le navigateur.
- Les distances sont calculées depuis Brignais, à vol d'oiseau.
