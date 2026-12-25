# My Recipes — simple cloud cookbook

A minimal Next.js recipe library with a left-hand category list, cloud storage via Supabase, source links, ingredient quantities, instructions and QR codes.

## Important: public access
You explicitly requested no login and no access protection. The included Supabase policies therefore allow anyone with the website address (and anyone else who discovers it) to read, add, edit and delete recipes. Do not store private or sensitive information here. This is intentionally not a secure private database.

## 1. Create the cloud database
1. Create a free project at https://supabase.com.
2. Open the project's SQL Editor.
3. Paste and run the contents of `supabase.sql`.
4. In Project Settings → API, copy the Project URL and anon/public key.

## 2. Configure the app
1. Copy `.env.example` to `.env.local`.
2. Add your Supabase URL and anon/public key.
3. Install Node.js 20+.
4. Run:
   ```bash
   npm install
   npm run dev
   ```
5. Open http://localhost:3000.

## 3. Publish the website
1. Push this folder to a GitHub repository.
2. Import the repository at https://vercel.com.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel Environment Variables.
4. Deploy.

## 4. AI import
"Fill in with AI" reads a recipe link or pasted text through Vercel AI Gateway and fills in the form for you to check. Recipes in other languages are translated into English; amounts are not converted. On Vercel it signs in with the project's own token, so no API key is needed. The model is set in `app/api/extract/route.ts` and is covered by the free monthly credit. For local development, set `AI_GATEWAY_API_KEY`. For YouTube, the description is read first; if the recipe is not there, a Gemini model watches the public video (up to 40 minutes). Instagram and some websites block automated reading; paste the caption or recipe text instead. There is no login, so anyone with the site address can use the import and spend the free credit.

## 5. Recipes by email
Emails sent to the Resend receiving address are posted to `/api/email`. Only addresses in `ALLOWED_SENDERS` can add recipes. Each email adds one recipe, from its text, its attached screenshots, photos or PDFs, or its first link, and it is marked "Needs review". If the link can't be read, the link is saved on its own. Set `RESEND_API_KEY` (full access), `RESEND_WEBHOOK_SECRET` and `ALLOWED_SENDERS` in Vercel, and subscribe the webhook to `email.received`.

## 6. Pictures
Every new recipe gets a picture: the photo from its recipe website if there is one, otherwise an AI-made one, which is labeled. Videos get an AI picture, with the thumbnail as a backup. You can also upload your own. AI pictures and uploads are stored in a public Vercel Blob store connected to the project. Daily limits are set in `lib/pictures.ts`.

## Current features
- Shopping list: combine several recipes, then send unticked ingredients to Notes, Keep or another app, or copy them (the choice of recipes is remembered per device)
- Recipe categories and search
- Add and edit recipes (ingredients and instructions; the source link is optional)
- Cloud persistence through Supabase
- Original source link and QR code
- Responsive layout suitable for phone and desktop

## Not yet included
- Consolidated shopping list
