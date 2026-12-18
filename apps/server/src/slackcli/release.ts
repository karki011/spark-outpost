import { SLACKCLI_VERSION } from '@spark-outpost/contracts';

export interface SlackcliAsset {
  name: string;
  sha256: string;
  bytes: number;
}

const ASSETS: Readonly<Record<string, SlackcliAsset>> = {
  'darwin-arm64': {
    name: 'slackcli-macos-arm64',
    sha256: '040fd77e7dc2a087512f4af3365e34a5a62fe4cbe9336e13ff1f99ef339f7c8a',
    bytes: 67_891_536,
  },
  'darwin-x64': {
    name: 'slackcli-macos',
    sha256: '57f06ade87966c72fb0ab67b25e714f6e14d7451de8c79e12ca27bc58b83cee5',
    bytes: 75_292_880,
  },
  'linux-x64': {
    name: 'slackcli-linux',
    sha256: '08ca9321b73f3640a52eb95836fb5746f76d9d687603a76a11e483c80e091d5f',
    bytes: 87_287_264,
  },
  'linux-arm64': {
    name: 'slackcli-linux-arm64',
    sha256: '66746fcefb201c20f3cc286a8c5bb7f1848ed728a5c0581e81bad51c4355cade',
    bytes: 87_214_376,
  },
  'win32-x64': {
    name: 'slackcli-windows.exe',
    sha256: '6bfe31c826c1b433a0b30e4d8b92dd17e54de39ae24f8584ae55454cd8eeeaa3',
    bytes: 92_083_200,
  },
};

export function slackcliAsset(
  platform: string = process.platform,
  arch: string = process.arch,
): SlackcliAsset | null {
  return ASSETS[`${platform}-${arch}`] ?? null;
}

export function slackcliAssetUrl(asset: SlackcliAsset): string {
  return `https://github.com/shaharia-lab/slackcli/releases/download/v${SLACKCLI_VERSION}/${asset.name}`;
}
