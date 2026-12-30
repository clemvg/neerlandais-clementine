# Rapport

**L'application est complète et tourne en simulation, sans aucune clé. Elle n'a encore jamais parlé au vrai Telegram, au vrai Mistral ni au vrai Supabase** : ce sera le rôle de [SETUP.md](SETUP.md), environ une heure. Le code est sur la branche `claude/pit-v1`.

## Ce qui marche, et comment je l'ai testé

| Quoi | Test |
|---|---|
| Leçon complète, 4 types d'exercices, correction expliquée, signalement, reprise après coupure réseau, envies, réglages | Joué dans un vrai navigateur au format téléphone, dès 320 px de large. Captures dans `docs/captures`. |
| Erreurs à J+1, J+3, J+7, flamme, révision sans validation | Tests automatiques sur 8 jours simulés |
| Bot : thèmes du dimanche, semaine, « Valider », « Modifier », « Voir comme elle », idées, photos, remarques, mots, progrès | Tests automatiques et simulateur dans le navigateur |
| Message à l'heure belge, passage à l'heure d'été, un seul rappel | Tests automatiques |
| Pannes et limites de l'IA, panne de Telegram | Pannes provoquées dans les tests |
| Accès réservé à deux comptes, admin séparé | Requêtes HTTP refusées comme prévu |
| Mode « en ligne » | App lancée comme sur Vercel, avec un vrai Postgres et une fausse IA par HTTP |

63 tests de règles réussis sur la base simulée et sur Postgres 16, plus un parcours navigateur complet. Une relecture indépendante a trouvé 9 défauts, dont 2 qui contournaient ta validation : tous sont corrigés.

## Ce qui manque ou reste à vérifier

- **Services réels :** jamais contactés. Le script des tâches planifiées (`supabase/production.sql`) n'a pas pu être exécuté ici.
- **Qualité des leçons de l'IA :** inconnue tant que Mistral n'est pas branché. La fausse IA recycle les leçons de cuisine.
- **Modèle gratuit :** je n'ai pas pu confirmer que `mistral-medium-latest` est ouvert au mode gratuit. Le modèle se change en une ligne.
- **Néerlandais :** j'ai écrit les 7 leçons de cuisine ; aucun néerlandophone ne les a relues.
- **Photos :** l'association photo-mot utilise 109 illustrations. L'IA peut y ajouter tes photos.
- **Vidéos :** conservées, mais l'IA ne lit que leur légende.

## À toi de choisir

1. **Qui relit les 7 leçons de cuisine ?** (a) toi, avec « Voir comme elle » ; (b) un proche néerlandophone ; (c) personne. **Recommandé : b**, car une erreur apprise se désapprend mal. Effort : 45 min.
2. **Le dépôt est public, avec le prénom de Clémentine. On le laisse ?** (a) le passer en privé ; (b) le laisser public. **Recommandé : a**, Vercel gratuit accepte un dépôt privé personnel. Effort : 2 min.
3. **Images des exercices ?** (a) garder les illustrations ; (b) ajouter peu à peu tes photos par le bot ; (c) brancher une banque de photos gratuite. **Recommandé : b**, déjà prévu et plus personnel. Effort : aucun, sinon nouvelle intégration à développer pour (c).
4. **Une leçon non validée à temps ?** (a) elle est perdue, comme aujourd'hui ; (b) elle glisse au prochain jour libre ; (c) un bouton « Reprogrammer ». **Recommandé : c**, tu gardes la main. Effort : petit développement.
5. **Flamme ratée un jour ?** (a) retour à zéro, comme aujourd'hui ; (b) un joker par semaine. **Recommandé : a** pour le premier mois, puis b si elle se décourage. Effort : petit développement pour (b).
