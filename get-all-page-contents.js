#!/usr/bin/env node

import { authentication } from './auth.js';
import { JSDOM } from 'jsdom';

// Function to extract text content from HTML
function extractTextContent(html) {
  try {
    const dom = new JSDOM(html);
    const document = dom.window.document;
    
    // Extract main content
    const bodyText = document.body.textContent.trim();
    
    // Create a summary (first 300 chars or so)
    const summary = bodyText.substring(0, 300).replace(/\s+/g, ' ');
    
    return summary.length < bodyText.length 
      ? `${summary}...` 
      : summary;
  } catch (error) {
    console.error('Error extracting text:', error);
    return 'Could not extract text content';
  }
}

// Main function
async function getAllPageContents() {
  try {
    const client = authentication.createGraphClient();
    
    // List pages
    console.log("Fetching all pages...");
    const pages = await client.api('/me/onenote/pages').get();
    
    if (!pages || !pages.value || pages.value.length === 0) {
      console.log("No pages found");
      return;
    }
    
    console.log(`Found ${pages.value.length} pages. Fetching content for each...`);
    
    // Process each page
    for (const page of pages.value) {
      console.log(`\n===== ${page.title} =====`);
      
      try {
        // Create direct HTTP request to the content endpoint
        const url = page.contentUrl;
        
        const response = await authentication.fetchPageContent(url);
        
        if (!response.ok) {
          console.error(`Error fetching ${page.title}: ${response.status} ${response.statusText}`);
          continue;
        }
        
        const content = await response.text();
        const textSummary = extractTextContent(content);
        
        console.log(`Last modified: ${new Date(page.lastModifiedDateTime).toLocaleString()}`);
        console.log(`Content summary: ${textSummary}`);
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
getAllPageContents(); 