import {
  clearDriveAccessToken,
  clearDriveOAuthUnavailable,
  connectGoogleDriveWithOAuth,
  getDriveAccessToken,
  setDriveOAuthUnavailable,
} from '../firebase';

export interface DriveFolderInfo {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedTime: string;
  md5Checksum?: string;
  appProperties?: Record<string, string>;
  verified: boolean;
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

async function parseDriveError(res: Response): Promise<string> {
  const txt = await res.text().catch(() => '');
  try {
    const json = JSON.parse(txt);
    return json?.error?.message || `Google Drive HTTP ${res.status}`;
  } catch {
    return txt || `Google Drive HTTP ${res.status}`;
  }
}

async function throwDriveResponseError(res: Response, expiredMessage: string): Promise<never> {
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new Error(expiredMessage);
  }
  const detail = await parseDriveError(res);
  if (res.status === 403) {
    clearDriveAccessToken();
    const msg = `Google Drive API denied access (403: ${detail}). Use Firebase Cloud Backup or Local JSON Backup below while Google Drive access is restricted.`;
    setDriveOAuthUnavailable('drive_api_403', msg);
    throw new Error(msg);
  }
  throw new Error(detail);
}

export function hasActiveDriveSession(): boolean {
  return Boolean(getDriveAccessToken());
}

export async function ensureDriveSessionToken(interactiveIfMissing = false): Promise<string> {
  const existing = getDriveAccessToken();
  if (existing) return existing;
  if (!interactiveIfMissing) {
    throw new Error('Google Drive OAuth token expired or not connected. Click "Connect Google Drive" first.');
  }
  const res = await connectGoogleDriveWithOAuth();
  if (!res.accessToken) {
    throw new Error('Google Sign-In completed but Drive API access token was not granted.');
  }
  clearDriveOAuthUnavailable();
  return res.accessToken;
}

export async function listDriveBackupFolders(token?: string): Promise<DriveFolderInfo[]> {
  const accessToken = token || (await ensureDriveSessionToken(false));
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and trashed=false");
  const res = await fetch(`${DRIVE_FILES_API}?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=30`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    await throwDriveResponseError(res, 'Google Drive OAuth session expired. Reconnect Google Drive.');
  }
  const data = await res.json();
  return Array.isArray(data?.files) ? data.files : [];
}

export async function ensureDriveBackupFolder(
  folderName = 'MY_SHOP_ERP_BACKUPS',
  preferredFolderId?: string
): Promise<DriveFolderInfo> {
  const accessToken = await ensureDriveSessionToken(false);

  if (preferredFolderId) {
    const verifyRes = await fetch(
      `${DRIVE_FILES_API}/${encodeURIComponent(preferredFolderId)}?fields=id,name,trashed,mimeType`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (verifyRes.ok) {
      const f = await verifyRes.json();
      if (f?.id && !f.trashed && f.mimeType === 'application/vnd.google-apps.folder') {
        return { id: f.id, name: f.name || folderName };
      }
    }
  }

  const escaped = folderName.replace(/'/g, "\\'");
  const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${escaped}' and trashed=false`);
  const searchRes = await fetch(`${DRIVE_FILES_API}?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchRes.ok) {
    await throwDriveResponseError(searchRes, 'Google Drive OAuth session expired. Reconnect Google Drive.');
  }
  const found = await searchRes.json();
  if (Array.isArray(found?.files) && found.files.length > 0) {
    return { id: found.files[0].id, name: found.files[0].name, modifiedTime: found.files[0].modifiedTime };
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    await throwDriveResponseError(createRes, 'Google Drive OAuth session expired. Reconnect Google Drive.');
  }
  const created = await createRes.json();
  return { id: created.id, name: created.name || folderName };
}

export async function uploadVerifiedJsonToDrive(params: {
  fileName: string;
  jsonString: string;
  folderId?: string;
  folderName?: string;
  metadataProps?: Record<string, string>;
}): Promise<DriveBackupFile> {
  const accessToken = await ensureDriveSessionToken(false);
  const folder = await ensureDriveBackupFolder(params.folderName || 'MY_SHOP_ERP_BACKUPS', params.folderId);

  const metadata = {
    name: params.fileName,
    mimeType: 'application/json',
    parents: [folder.id],
    appProperties: {
      app: 'MY_SHOP_ERP',
      ...(params.metadataProps || {}),
    },
  };

  const boundary = `erp_drive_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${params.jsonString}\r\n` +
    `--${boundary}--`;

  const uploadRes = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,size,md5Checksum,modifiedTime,appProperties`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!uploadRes.ok) {
    await throwDriveResponseError(uploadRes, 'Google Drive OAuth token expired during upload. Please reconnect Google Drive.');
  }
  const uploaded = await uploadRes.json();
  if (!uploaded?.id) {
    throw new Error('Google Drive upload response did not return a file ID.');
  }

  // Real verification read-back from Drive API before declaring Verified
  const verified = await verifyDriveBackupFile(uploaded.id);
  if (!verified.verified || verified.sizeBytes <= 0) {
    throw new Error('Google Drive verification read-back reported an empty or invalid file.');
  }
  return verified;
}

export async function verifyDriveBackupFile(fileId: string): Promise<DriveBackupFile> {
  const accessToken = await ensureDriveSessionToken(false);
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?fields=id,name,size,modifiedTime,md5Checksum,appProperties,trashed`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    await throwDriveResponseError(res, 'Google Drive OAuth token expired. Reconnect Google Drive.');
  }
  const f = await res.json();
  const sizeBytes = Number(f?.size || 0);
  return {
    id: f.id,
    name: f.name,
    sizeBytes,
    modifiedTime: f.modifiedTime || new Date().toISOString(),
    md5Checksum: f.md5Checksum,
    appProperties: f.appProperties,
    verified: Boolean(f?.id && !f.trashed && sizeBytes > 0),
  };
}

export async function listDriveBackupFiles(folderId?: string, folderName = 'MY_SHOP_ERP_BACKUPS'): Promise<DriveBackupFile[]> {
  const accessToken = await ensureDriveSessionToken(false);
  const folder = await ensureDriveBackupFolder(folderName, folderId);
  const q = encodeURIComponent(`'${folder.id}' in parents and trashed=false and mimeType='application/json'`);
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${q}&fields=files(id,name,size,modifiedTime,md5Checksum,appProperties)&orderBy=modifiedTime desc&pageSize=30`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    await throwDriveResponseError(res, 'Google Drive OAuth token expired.');
  }
  const data = await res.json();
  const files = Array.isArray(data?.files) ? data.files : [];
  return files.map((f: any) => ({
    id: f.id,
    name: f.name,
    sizeBytes: Number(f.size || 0),
    modifiedTime: f.modifiedTime || '',
    md5Checksum: f.md5Checksum,
    appProperties: f.appProperties,
    verified: Number(f.size || 0) > 0,
  }));
}

export async function downloadDriveBackupJson(fileId: string): Promise<string> {
  const accessToken = await ensureDriveSessionToken(false);
  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    await throwDriveResponseError(res, 'Google Drive OAuth token expired.');
  }
  return await res.text();
}

export async function deleteDriveBackupFileSafe(
  fileIdToDelete: string,
  newerVerifiedFileId: string
): Promise<void> {
  if (!newerVerifiedFileId || newerVerifiedFileId === fileIdToDelete) {
    throw new Error('Cannot delete an older backup without confirming a separate newer verified backup.');
  }
  const newer = await verifyDriveBackupFile(newerVerifiedFileId);
  if (!newer.verified) {
    throw new Error('Newer backup could not be verified on Google Drive; old backup preserved.');
  }
  const accessToken = await ensureDriveSessionToken(false);
  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileIdToDelete)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    await throwDriveResponseError(res, 'Google Drive OAuth token expired.');
  }
}
