#!/usr/bin/env node

import { authentication } from './auth.js';
import { JSDOM } from 'jsdom';

// Extract readable text from HTML
function extractReadableText(html) {
  try {
    const dom = new JSDOM(html);
    const document = dom.window.document;
    
    // Remove scripts
    const scripts = document.querySelectorAll('script');
    scripts.forEach(script => script.remove());
    
    // Extract text from each paragraph, list item, heading, etc. and preserve structure
    let text = '';
    
    // Process headings
    document.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(heading => {
      text += `\n${heading.textContent.trim()}\n${'-'.repeat(heading.textContent.length)}\n`;
    });
    
    // Process paragraphs
    document.querySelectorAll('p').forEach(paragraph => {
      const content = paragraph.textContent.trim();
      if (content) {
        text += `${content}\n\n`;
      }
    });
    
    // Process lists
    document.querySelectorAll('ul, ol').forEach(list => {
      text += '\n';
      list.querySelectorAll('li').forEach((item, index) => {
        const content = item.textContent.trim();
        if (content) {
          text += `${index + 1}. ${content}\n`;
        }
      });
      text += '\n';
    });
    
    // Process divs and spans (might contain important content)
    document.querySelectorAll('div, span').forEach(element => {
      // Only include direct text nodes that are not already included via paragraphs, lists, etc.
      if (element.childNodes.length === 1 && element.childNodes[0].nodeType === 3) {
        const content = element.textContent.trim();
        if (content) {
          text += `${content}\n\n`;
        }
      }
    });
    
    // Process tables
    document.querySelectorAll('table').forEach(table => {
      text += '\nTable content:\n';
      table.querySelectorAll('tr').forEach(row => {
        const cells = Array.from(row.querySelectorAll('td, th'))
          .map(cell => cell.textContent.trim())
          .join(' | ');
        text += `${cells}\n`;
      });
      text += '\n';
    });
    
    // Fallback: If no specific elements were processed, get all body text
    if (!text.trim()) {
      text = document.body.textContent.trim().replace(/\s+/g, ' ');
    }
    
    return text;
  } catch (error) {
    console.error('Error extracting text:', error);
    return 'Error: Could not extract readable text from HTML content.';
  }
}

// Main function
async function readAllPages() {
  try {
    const client = authentication.createGraphClient();
    
    // List pages
    console.log("Fetching all pages...");
    const pages = await client.api('/me/onenote/pages').get();
    
    if (!pages || !pages.value || pages.value.length === 0) {
      console.log("No pages found");
      return;
    }
    
    console.log(`Found ${pages.value.length} pages. Reading full content for each...\n`);
    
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
        
        const htmlContent = await response.text();
        const readableText = extractReadableText(htmlContent);
        
        console.log(readableText);
        console.log("\n");
      } catch (error) {
        console.error(`Error processing ${page.title}:`, error.message);
        process.exitCode = 1;
      }
    }
    
    if (!process.exitCode) {
      console.log("\nAll pages have been read. You can now ask questions about their content.");
    }
    
  } catch (error) {
    console.error("Error:", error);
    process.exitCode = 1;
  }
}

// Run the function
readAllPages(); 