# Plan

**Pit** : une Mini App Telegram et un bot, dans un seul projet Next.js.

```
Supabase pg_cron (toutes les 5 min) ─► /api/cron ─► scheduler ─► Telegram
Telegram ─► /api/telegram ─► bot ─► file de tâches (jobs) ─► IA ─► leçons JSON validées
Mini App ─► /api/rpc/[action] (identité Telegram vérifiée) ─► services ─► Postgres
```

| Dossier | Rôle |
|---|---|
| `src/adapters` | Interfaces remplaçables : base, Telegram, stockage, IA. Une version réelle et une simulée. |
| `src/lib` | Fonctions pures : heure belge, format des leçons, correction, identité. |
| `src/services` | Règles du produit : séances, erreurs, semaines, bot, planificateur. |
| `src/content` | Les 7 leçons de cuisine, la leçon de secours, la bibliothèque d'images. |
| `supabase` | Schéma (`migrations/0001_init.sql`) et réglages de production. |

Tables principales : `weeks` (thème, angles) → `lessons` (JSON, statut) → `sessions` (contenu figé du jour) → `attempts` (réponses) → `errors` (reprises J+1, J+3, J+7). Autour : `ideas`, `media`, `words`, `remarks`, `reports`, `jobs`, `once`, `settings`, `bot_state`.
