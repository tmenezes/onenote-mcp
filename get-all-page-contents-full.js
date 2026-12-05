#!/usr/bin/env node

import { authentication } from './auth.js';

// Main function
async function getAllPagesFullContent() {
  try {
    const client = authentication.createGraphClient();
    
    // List pages
    console.log("Fetching all pages...");
    const pages = await client.api('/me/onenote/pages').get();
    
    if (!pages || !pages.value || pages.value.length === 0) {
      console.log("No pages found");
      return;
    }
    
    console.log(`Found ${pages.value.length} pages. Fetching full content for each...\n`);
    
    // Process each page
    for (const page of pages.value) {
      console.log(`\n==================================================================`);
      console.log(`PAGE: ${page.title}`);
      console.log(`Last modified: ${new Date(page.lastModifiedDateTime).toLocaleString()}`);
      console.log(`==================================================================\n`);
      
      try {
        // Create direct HTTP request to the content endpoint
        const url = page.contentUrl;
        
        const response = await authentication.fetchPageContent(url);
        
        if (!response.ok) {
          console.error(`Error fetching ${page.title}: ${response.status} ${response.statusText}`);
          continue;
        }
        
        const content = await response.text();
        
        // Extract text content from HTML for easier reading
        console.log("FULL HTML CONTENT:");
        console.log(content);
        console.log("\n");
      } catch (error) {
        console.error(`Error processing ${page.title}:`, error.message);
        process.exitCode = 1;
      }
    }
    
  } catch (error) {
    console.error("Error:", error);
    process.exitCode = 1;
  }
}

// Run the function
getAllPagesFullContent(); 