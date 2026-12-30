# Mettre Pit en ligne

Compte une petite heure. Tout utilise des offres gratuites, sans carte bancaire à ma connaissance. Les noms de menus peuvent avoir légèrement changé.

**Règle d'or :** les clés vont dans `.env.local` (jamais envoyé sur GitHub) et dans Vercel, nulle part ailleurs.

## 1. Préparer le projet

Installe [Node.js](https://nodejs.org) 22 ou plus, récupère le projet, puis :

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fusionne la branche `claude/pit-v1` dans `main` sur GitHub : Vercel publie `main`.

## 2. Le bot Telegram

1. Dans Telegram, écris à **@BotFather** : `/newbot`, choisis un nom et un identifiant.
2. Copie le jeton dans `.env.local`, ligne `TELEGRAM_BOT_TOKEN`.
3. Envoie « bonjour » au bot depuis **ton** téléphone, puis depuis celui de **Clémentine**. C'est indispensable : un bot ne peut pas écrire le premier.
4. Affiche les deux identifiants :

```bash
npm run telegram -- ids
```

5. Reporte-les dans `ADMIN_TELEGRAM_ID` (toi) et `STUDENT_TELEGRAM_ID` (elle).

## 3. Supabase (base et médias)

1. Crée un compte sur https://supabase.com, puis un projet, région **West EU (Ireland)**, la même que dans `vercel.json` (`dub1`). Garde le mot de passe de la base.
2. Bouton **Connect** → **Transaction pooler** (port 6543). Copie l'adresse dans `DATABASE_URL` et remplace `[YOUR-PASSWORD]`. Si le mot de passe contient des symboles, choisis-en plutôt un en lettres et chiffres.
3. **Project Settings → API Keys** : copie une clé **secrète** (`sb_secret_…`) dans `SUPABASE_SECRET_KEY`, et l'adresse du projet (`https://xxxx.supabase.co`) dans `SUPABASE_URL`.
4. Crée les tables :

```bash
npm run db:migrate
```

## 4. Mistral (l'IA)

1. Crée un compte sur https://console.mistral.ai et active le mode gratuit (vérification par téléphone).
2. Crée une clé API et copie-la dans `LLM_API_KEY`.
3. En mode gratuit, tes données peuvent servir à l'entraînement : cherche l'option de refus dans les réglages de confidentialité, et n'envoie pas de photos intimes.
4. Si le bot te dit « L'IA refuse la requête », le modèle n'est peut-être pas ouvert au mode gratuit : essaie `LLM_MODEL=mistral-small-latest`.

## 5. Vercel (l'application)

1. Crée un compte sur https://vercel.com avec GitHub, puis **Add New → Project** et importe ce dépôt.
2. Invente un secret pour les tâches planifiées et mets-le dans `CRON_SECRET` :

```bash
openssl rand -hex 32
```

3. Dans **Environment Variables**, copie toutes les lignes remplies de `.env.local`. Pour `APP_URL`, mets l'adresse finale, par exemple `https://pit-clementine.vercel.app`, sans barre à la fin.
4. **Deploy**. Vérifie l'adresse réelle ; si elle diffère d'`APP_URL`, corrige la variable et redéploie. Mets la même valeur dans `.env.local`.

## 6. Les tâches planifiées

1. Dans Supabase, ouvre **SQL Editor** et colle le contenu de [supabase/production.sql](supabase/production.sql).
2. Remplace les deux valeurs entre `< >` (adresse Vercel et `CRON_SECRET`), chevrons compris. Ne les enregistre pas dans le fichier du dépôt.
3. Exécute **une seule fois**.

## 7. Brancher le bot et les leçons

```bash
npm run telegram -- brancher
```

```bash
npm run db:seed
```

La seconde commande installe la semaine de cuisine à partir de lundi prochain. Pour un autre jour : `npm run db:seed -- 2027-01-11`.

## 8. Vérifier

1. Envoie `/semaine` au bot : la semaine de cuisine apparaît. Relis, puis « Tout valider ».
2. Appuie sur « Voir comme elle » : la leçon s'ouvre dans Telegram.
3. Envoie une photo avec une légende, puis `/admin` → Idées : elle s'affiche, avec une description de l'IA après une minute ou deux.
4. Dans Supabase, SQL Editor, `select status_code, created from net._http_response order by created desc limit 5;` doit montrer des `200`.
5. À 19 h, tu reçois la leçon du lendemain. Le lendemain à 8 h, Clémentine reçoit la sienne.

## En cas de souci

| Symptôme | À vérifier |
|---|---|
| Le bot ne répond pas | `npm run telegram -- brancher`, puis les journaux Vercel (**Logs**). Une variable manquante y est nommée. |
| « Ouvre l'application depuis Telegram » | Ferme et rouvre l'app depuis un bouton du bot : l'identité expire après 24 h. |
| Aucun message automatique | Étape 6 : adresse et secret identiques à ceux de Vercel, réponse `200`. |
| `401` à la vérification | `CRON_SECRET` diffère entre Vercel et Supabase. |
| Clémentine ne reçoit rien | Elle doit avoir écrit au bot au moins une fois. |
| L'IA est lente | Normal en gratuit : les demandes passent une par une, avec des pauses. Tu es prévenu en cas d'échec. |

**Changer le secret ou l'adresse dans Supabase :**

```sql
select vault.update_secret((select id from vault.secrets where name = 'pit_cron_secret'), 'NOUVELLE_VALEUR');
```

**Si une clé fuite :** régénère-la chez le fournisseur (`/revoke` chez @BotFather pour le bot), remplace-la dans Vercel et `.env.local`, redéploie, puis relance `npm run telegram -- brancher`.
