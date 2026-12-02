import { readFileSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { CONTENT_SECURITY_POLICY_HEADER, DEPLOYMENT_META_NAME } from '@spark-outpost/contracts';
import { precompressedSuffix } from './precompressed.ts';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const HOSTED_META = `<meta name="${DEPLOYMENT_META_NAME}" content="hosted" />`;

function isApiPath(req: Request): boolean {
  return req.path.startsWith('/api/');
}

function pagePolicy(policy: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!isApiPath(req)) res.setHeader(CONTENT_SECURITY_POLICY_HEADER, policy);
    next();
  };
}

function hostedPage(root: string): () => string {
  let page: string | null = null;
  return () => {
    page ??= readFileSync(path.join(root, 'index.html'), 'utf8').replace(
      /<head>/i,
      `<head>\n    ${HOSTED_META}`,
    );
    return page;
  };
}

export interface WebAppOptions {
  hosted?: boolean;
}

export function webApp(root: string, policy: string, { hosted = false }: WebAppOptions = {}) {
  const hashedAssets = path.join(path.resolve(root), 'assets') + path.sep;
  const serveStatic = express.static(root, {
    index: false,
    setHeaders: (res, file) => {
      if (file.startsWith(hashedAssets)) res.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL);
    },
  });
  const serveFile = (req: Request, res: Response, next: NextFunction) => {
    const suffix = precompressedSuffix(root, req.path, req, res);
    if (suffix) req.url = req.path + suffix + req.url.slice(req.path.length);
    serveStatic(req, res, next);
  };
  const markedPage = hosted ? hostedPage(root) : null;
  const files = express.Router();
  files.use(pagePolicy(policy));
  files.use((req: Request, res: Response, next: NextFunction) => {
    if (isApiPath(req) || (markedPage && req.path.startsWith('/index.html'))) next();
    else serveFile(req, res, next);
  });
  const page = express.Router();
  page.use(pagePolicy(policy));
  page.get('/{*path}', (req: Request, res: Response, next: NextFunction) => {
    if (isApiPath(req)) {
      next();
      return;
    }
    if (markedPage) {
      res.set('Cache-Control', 'no-store').type('html').send(markedPage());
      return;
    }
    const suffix = precompressedSuffix(root, '/index.html', req, res);
    res.sendFile(`index.html${suffix}`, { root });
  });
  return { files, page };
}
