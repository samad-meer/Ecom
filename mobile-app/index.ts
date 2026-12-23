import { registerRootComponent } from 'expo';

// First import on purpose: Sentry has to be listening before any other module
// runs, or an error thrown while the app is still starting goes unreported —
// and startup crashes are the ones users never work around.
import { initCrashReporting } from './src/services/crashReporting';

initCrashReporting();

// Also into the admin's activity log, which needs no outside service. Written
// to the phone before the app closes, and sent on the next launch.
// And every message box that tells someone a thing failed, from whichever
// screen shows it.
import { installAlertReporting, installGlobalErrorReporting } from './src/services/activityEvents';

installGlobalErrorReporting();
installAlertReporting();

// Before anything can make a request: a web page sent in place of an API
// answer is turned into an error the screens can show, and requests that get
// no answer are noted for the activity log (see apiGuard.ts).
import { installApiGuard } from './src/services/apiGuard';

installApiGuard();

// Imported for its side effect: the module defines the background location task
// at import time. Android restarts the JS bundle headlessly to deliver a
// location batch, and nothing renders in that context — so the definition has
// to run from the entry point, before React is involved at all.
import './src/services/locationService';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
