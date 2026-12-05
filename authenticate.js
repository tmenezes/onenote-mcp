import { authentication } from './auth.js';

try {
  console.log('Starting authentication. If sign-in is required, a URL and code will appear below.');
  await authentication.authenticate(info => console.log(`\n${info.message}`));
  console.log('\nAuthentication successful. Credentials are stored in the protected cache.');
} catch (error) {
  console.error('Authentication error:', error.message);
  process.exitCode = 1;
}
