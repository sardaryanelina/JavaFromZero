// Run locally/on the private host with the server STOPPED. No web privilege endpoint.
// Usage: node scripts/provision-instructor.js instructor@example.com
const path = require('node:path');
const root=path.join(__dirname,'..');
require('../config').loadConfiguration(root);
const {resolveDataDirectory,initializeStorage,readJsonFile,saveJsonFile}=require('../storage');
const {roleOf,versionOf}=require('../teaching');
const email=(process.argv[2]||'').trim().toLowerCase();
if(!email || process.argv.length!==3){console.error('Usage: node scripts/provision-instructor.js instructor@example.com');process.exit(1);}
const directory=resolveDataDirectory(root,process.env.DATA_DIR,process.env.NODE_ENV==='production');
const {usersFile,selectionsFile}=initializeStorage(directory);
const users=readJsonFile(usersFile), user=users.find(u=>u.email===email);
if(!user){console.error('Register your dedicated instructor account first.');process.exit(1);}
if(users.some(u=>u.email!==email&&roleOf(u)==='instructor')){console.error('An instructor account already exists. No changes made.');process.exit(1);}
const selections=readJsonFile(selectionsFile);
if([...selections.enrollments,...selections.availability].some(e=>e.email===email)){console.error('Use a dedicated account without student enrollment or availability.');process.exit(1);}
if(roleOf(user)==='instructor'){console.log('This account is already an instructor.');process.exit(0);}
user.role='instructor';user.authVersion=versionOf(user)+1;
saveJsonFile(usersFile,users);
console.log('Instructor role assigned. Restart the server and log in again.');
