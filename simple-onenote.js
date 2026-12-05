import { authentication } from './auth.js';

async function listNotebooks() {
  try {
    const client = authentication.createGraphClient();

    // Get notebooks
    console.log('Fetching notebooks...');
    const response = await client.api('/me/onenote/notebooks').get();
    
    console.log('\nYour OneNote Notebooks:');
    console.log('=======================');
    
    if (response.value.length === 0) {
      console.log('No notebooks found.');
    } else {
      response.value.forEach((notebook, index) => {
        console.log(`${index + 1}. ${notebook.displayName}`);
      });
    }

  } catch (error) {
    console.error('Error listing notebooks:', error);
    process.exitCode = 1;
  }
}

// Run the function
listNotebooks(); 