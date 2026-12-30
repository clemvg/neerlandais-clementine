# Décisions prises en autonomie

Toutes sont réversibles. L'option la plus simple l'emporte.

**Produit**
- **Nom : Pit.** « Pit hebben », en néerlandais, c'est avoir du peps ; un « pit » est aussi un pépin. La mascotte est une clémentine et la semaine se remplit quartier par quartier.
- **Retour des erreurs :** J+1, J+3 et J+7 comptés depuis l'erreur. Une rechute repart à J+1 ; trois réussites et c'est acquis. Chaque leçon commence par 3 erreurs récentes au plus, puis 2 retours au plus. S'il n'y a pas d'erreur la veille, il n'y a pas de reprise.
- **Longueur :** 10 à 12 exercices nouveaux, 15 au maximum avec les reprises. Une seule tentative par exercice.
- **Flamme :** un jour compte quand la leçon est finie. Terminée après minuit, elle compte pour la veille. Un jour où l'app n'a rien envoyé ne la casse pas.
- **Sans validation :** la révision mélange exercices ratés et déjà vus, sans IA. Au tout début, une leçon de secours rédigée à la main sert de réserve. La leçon non validée reste visible, marquée « Non envoyée », mais n'est pas reprogrammée.
- **Ouverture avant l'heure :** possible si la leçon est validée.
- **Correction par l'IA :** la leçon repasse « à valider », même si elle l'était déjà. Une retouche à la main dans l'écran admin garde le statut.
- **Une leçon commencée ou envoyée est figée.**
- **Tout message libre de l'admin va dans la boîte à idées**, avec un bouton pour en faire une remarque générale. Un texte de Clémentine au bot va dans ses envies.
- **Un exercice signalé** ne revient plus dans les reprises et l'admin est prévenu aussitôt.
- **Clémentine règle** son niveau et ses deux heures ; l'admin règle tout.
- **Après 23 h, aucun message en retard** ne part.

**Contenu**
- **« Photo-mot » : illustrations.** 109 images libres (MIT) sont intégrées, faute de source de photos sûre et gratuite. Tes propres photos de la boîte à idées peuvent être utilisées par l'IA dans les exercices.
- **Vidéos :** l'IA ne lit que la légende.
- **Langue :** néerlandais standard de Belgique (ajuin, frigo, goesting), sans dialecte, avec l'équivalent des Pays-Bas quand il diffère.

**Technique**
- **Même SQL partout :** PGlite (Postgres embarqué) en local, Supabase en ligne. La simulation teste donc le vrai schéma.
- **Accès à la base uniquement par le serveur.** La sécurité par ligne est active sans aucune règle : les clés publiques Supabase ne voient rien.
- **pg_cron appelle l'app toutes les 5 minutes**, et l'app calcule l'heure belge. Les tâches de Vercel gratuit ne passent qu'une fois par jour.
- **Une seule tâche IA à la fois**, avec attente croissante en cas de limite. Thèmes : si l'IA est en panne, tes idées sont proposées telles quelles.
- **Simulation impossible sur Vercel :** sans jeton Telegram, l'app refuse de démarrer.
- **Format JSON simple plutôt que schéma imposé à l'IA :** compatible avec plus de fournisseurs, puis validation stricte et deux corrections automatiques.
- **Travail sur la branche `claude/pit-v1`**, sans demande de fusion.
