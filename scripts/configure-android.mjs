import fs from 'node:fs';
const path='android/app/src/main/AndroidManifest.xml';
let xml=fs.readFileSync(path,'utf8');
if(!xml.includes('android:scheme="gchautari"')){
 const activity=xml.match(/<activity\b[\s\S]*?<\/activity>/);
 if(!activity)throw new Error('Main Android activity not found in manifest');
 const intent='<intent-filter android:label="G CHAUTARI authentication"><action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.DEFAULT" /><category android:name="android.intent.category.BROWSABLE" /><data android:scheme="gchautari" android:host="auth" /></intent-filter>';
 const updated=activity[0].replace('</activity>',intent+'</activity>');
 xml=xml.replace(activity[0],updated);
 fs.writeFileSync(path,xml);
}
if(!fs.readFileSync(path,'utf8').includes('android:scheme="gchautari"'))throw new Error('Deep-link intent filter was not added');
console.log('Android deep-link intent filter configured: gchautari://auth');
