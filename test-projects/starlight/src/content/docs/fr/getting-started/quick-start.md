---
title: Démarrage rapide
description: Vos premiers horaires de marée en moins d'une minute.
sidebar:
  order: 2
  label: Démarrage rapide
---

Une fois Tideline [installé](/fr/getting-started/installation/), demandez-lui les marées du jour dans n'importe quel port, par son nom :

```sh
tideline tide whitby
```

Il affiche les pleines et basses mers de la journée, en heure locale, avec leur hauteur au-dessus du zéro des cartes :

```text
Whitby, 1 December 2026
  High  05:12  5.4 m
  Low   11:31  0.9 m
  High  17:40  5.1 m
  Low   23:52  1.2 m
```

Pour un autre jour, ajoutez une date. Pour une semaine, ajoutez `--days 7` :

```sh
tideline tide whitby 2026-12-24
tideline tide whitby --days 7
```

Vous ne connaissez pas le nom du port ? Cherchez-le :

```sh
tideline harbours search "st ives"
```

Ensuite, [choisissez un port d'attache](/fr/getting-started/configuration/) pour ne plus avoir à indiquer son nom.
