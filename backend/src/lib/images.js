import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';
import { randomToken } from './security.js';
import { badRequest, unavailable } from './errors.js';

const cloudReady = Boolean(config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret);
if (cloudReady) {
  cloudinary.config({ cloud_name: config.cloudinary.cloudName, api_key: config.cloudinary.apiKey, api_secret: config.cloudinary.apiSecret, secure: true });
}
export const uploadsDir = new URL('../../uploads/', import.meta.url);

/** Looks at the file's own bytes. The name and type sent by the browser are never trusted. */
export function imageType(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

export async function storeImage(buffer) {
  const type = imageType(buffer);
  if (!type) throw badRequest('Only JPG, PNG and WebP pictures can be uploaded.', 'bad_image');
  if (cloudReady) {
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.upload_stream(
        { folder: config.cloudinary.folder, resource_type: 'image', allowed_formats: ['jpg', 'png', 'webp'], transformation: [{ width: 1600, height: 1600, crop: 'limit' }] },
        (err, ok) => (err ? reject(unavailable(`Cloudinary refused the picture: ${err.message}`)) : resolve(ok)),
      ).end(buffer);
    });
    return { url: result.secure_url, publicId: result.public_id };
  }
  if (config.production) throw unavailable('Picture uploads are off until the Cloudinary keys are set on the server.', 'cloudinary_not_configured');
  await mkdir(uploadsDir, { recursive: true });
  const name = `${randomToken(12)}.${type}`;
  await writeFile(new URL(name, uploadsDir), buffer);
  return { url: `${config.apiUrl}/uploads/${name}`, publicId: `local:${name}` };
}

export async function removeImage(publicId) {
  if (!publicId) return;
  try {
    if (publicId.startsWith('local:')) await unlink(new URL(publicId.slice(6), uploadsDir));
    else if (cloudReady) await cloudinary.uploader.destroy(publicId);
  } catch (err) {
    console.error('Could not remove a stored picture:', err.message);
  }
}
