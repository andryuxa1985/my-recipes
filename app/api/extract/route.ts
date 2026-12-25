import { NextResponse } from "next/server";
export async function POST(req:Request) {
  const {url}=await req.json();
  if(!url || !/^https?:\/\//i.test(url)) return NextResponse.json({error:"Enter a valid http or https URL."},{status:400});
  // Extraction provider integration is intentionally left as a clear extension point.
  // Many Instagram pages and some YouTube pages block server-side retrieval; a transcript
  // or user-pasted recipe text may be needed for reliable extraction.
  return NextResponse.json({
    title:"",
    source_url:url,
    source_type:/youtu\.be|youtube\.com/i.test(url)?"youtube":/instagram\.com/i.test(url)?"instagram":"website",
    category:"Uncategorized",
    description:"",
    servings:null,
    prep_minutes:null,
    cook_minutes:null,
    ingredients:[],
    instructions:[],
    extraction_status:"needs_provider",
    message:"The link is saved. Connect an AI extraction provider to automatically read this source. For Instagram and some video links, provide a transcript or pasted caption."
  });
}