// Runs after "cap sync": adds the private server address to the APK. It never goes into www/,
// because the desktop server publishes that folder.
import fs from "node:fs";
import vm from "node:vm";

const src = "android/local-config.js";
const code = fs.existsSync(src) ? fs.readFileSync(src, "utf8") : "window.DROBNE_LOCAL = {};\n";
const sandbox = { window: {} };
vm.runInNewContext(code, sandbox);
const server = sandbox.window.DROBNE_LOCAL?.server;
const host = server ? new URL(server).hostname : "127.0.0.1";

fs.writeFileSync("android/app/src/main/assets/public/local-config.js", code);
fs.writeFileSync("android/app/src/main/res/xml/network_security_config.xml", `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">${host}</domain>
    </domain-config>
</network-security-config>
`);
