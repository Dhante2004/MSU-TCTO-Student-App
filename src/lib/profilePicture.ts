import { updateProfile, type User } from 'firebase/auth';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';

const MAX_SOURCE_SIZE = 10 * 1024 * 1024;
const MAX_UPLOAD_SIZE = 2 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 512;
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function uploadProfilePicture(user: User, file: File): Promise<string> {
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }
  if (file.size > MAX_SOURCE_SIZE) {
    throw new Error('Choose an image smaller than 10 MB.');
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('Your browser could not prepare this image.');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const optimizedImage = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.82)
  );
  if (!optimizedImage) {
    throw new Error('Your browser could not prepare this image.');
  }
  if (optimizedImage.size > MAX_UPLOAD_SIZE) {
    throw new Error('This image is still too large after optimization. Try another image.');
  }

  const imageRef = ref(storage, `profilePictures/${user.uid}/avatar.webp`);
  await uploadBytes(imageRef, optimizedImage, {
    contentType: 'image/webp',
    cacheControl: 'public,max-age=3600',
  });
  const downloadUrl = await getDownloadURL(imageRef);
  const photoUrl = `${downloadUrl}${downloadUrl.includes('?') ? '&' : '?'}v=${Date.now()}`;
  await updateProfile(user, { photoURL: photoUrl });
  return photoUrl;
}
