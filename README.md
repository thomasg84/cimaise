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
