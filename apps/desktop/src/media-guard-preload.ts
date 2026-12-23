import { contextBridge } from 'electron';
import { capturesDisplay, guardMediaInPage, hideDisplayCapture } from './media-guard-page.ts';

contextBridge.executeInMainWorld({ func: guardMediaInPage });
if (!capturesDisplay(process.platform, process.getSystemVersion()))
  contextBridge.executeInMainWorld({ func: hideDisplayCapture });
