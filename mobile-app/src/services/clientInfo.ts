import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';

/**
 * Which build of the app this is, and on what phone. Sent with every request
 * (the X-Client header) and with every crash report, so the admin's activity
 * page can show who has installed the new version and which phones a crash
 * happens on.
 */

// Header values must be plain ASCII, and the server splits the brackets on
// ";", so a phone name is reduced to letters, digits and simple punctuation.
const plain = (text: string, max: number) =>
  text
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[;()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const deviceName = (): string => {
  try {
    const maker = Device.manufacturer ?? '';
    const model = Device.modelName ?? '';
    // "samsung SM-A245F". Some phones already start the model with the maker.
    const name = model.toLowerCase().startsWith(maker.toLowerCase()) ? model : `${maker} ${model}`;
    return plain(name, 60);
  } catch {
    return '';
  }
};

const osVersion = (): string => {
  try {
    // "14" rather than Android's API level (34), which nobody recognises.
    return plain(String(Device.osVersion || Platform.Version || ''), 20);
  } catch {
    return '';
  }
};

export const APP_INFO = {
  version: plain(String(Constants.expoConfig?.version ?? ''), 20),
  platform: Platform.OS as string,
  os: osVersion(),
  device: deviceName(),
};

/** "century-app/1.1.0 (android 14; samsung SM-A245F)" */
export const CLIENT_HEADER =
  `century-app/${APP_INFO.version || '0'} (${[APP_INFO.platform, APP_INFO.os].filter(Boolean).join(' ')}` +
  `${APP_INFO.device ? `; ${APP_INFO.device}` : ''})`;
