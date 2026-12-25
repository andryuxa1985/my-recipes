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

## 4. AI extraction
The initial app saves and organizes recipes manually. The `/api/extract` route is an integration placeholder, not a functioning AI extractor. To enable automatic extraction, connect an AI provider and a reliable URL/transcript extraction service. YouTube and Instagram often restrict automated access; users may need to paste a caption, transcript, or recipe text. Do not promise that every social link can be extracted automatically.

## Current features
- Recipe categories and search
- Add/edit-at-entry recipe data (ingredients and instructions)
- Cloud persistence through Supabase
- Original source link and QR code
- Responsive layout suitable for phone and desktop

## Not yet included
- Automatic AI extraction and conversion from URLs
- Recipe editing after saving
- Serving-size scaling
- Consolidated shopping list
- Image uploads
