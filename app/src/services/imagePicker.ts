import * as ImagePicker from 'expo-image-picker';

/** Shape `api.postForm`/`putForm` append to a React Native FormData. */
export interface PickedFile {
  uri: string;
  name: string;
  type: string;
}

const toFile = (asset: ImagePicker.ImagePickerAsset, fallbackName: string): PickedFile => {
  const extension = asset.uri.split('.').pop()?.toLowerCase() || 'jpg';
  return {
    uri: asset.uri,
    name: asset.fileName || `${fallbackName}.${extension}`,
    type: asset.mimeType || `image/${extension === 'jpg' ? 'jpeg' : extension}`,
  };
};

/**
 * Deposit slips and KYC photos are read by a human on the other end, so they
 * are compressed but not downscaled to thumbnails. Returns null when the user
 * cancels or denies the permission — callers treat both as "no file".
 */
export const pickImage = async (
  source: 'library' | 'camera',
  fallbackName = 'upload'
): Promise<PickedFile | null> => {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.7,
    allowsEditing: source === 'library',
    ...(source === 'library'
      ? { preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible }
      : {}),
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets?.length) return null;
  return toFile(result.assets[0], fallbackName);
};

/**
 * Records a short video on the camera (Icchhamati video KYC), capped at 30
 * seconds. Medium quality applies on iOS only.
 */
export const recordVideo = async (fallbackName = 'video-kyc'): Promise<PickedFile | null> => {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return null;
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["videos"],
    videoMaxDuration: 30,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
  });
  return videoFile(result, fallbackName);
};

/** An existing recording from the gallery, as the web lets the retailer choose a file. */
export const pickVideo = async (fallbackName = 'video-kyc'): Promise<PickedFile | null> => {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"] });
  return videoFile(result, fallbackName);
};

const videoFile = (result: ImagePicker.ImagePickerResult, fallbackName: string): PickedFile | null => {
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  // The server takes 100 MB; Android cameras ignore videoQuality, so a
  // 30-second clip there is often 30-60 MB.
  if (asset.fileSize && asset.fileSize > 100 * 1024 * 1024) {
    throw new Error('The video must be 100 MB or smaller.');
  }
  return {
    uri: asset.uri,
    name: asset.fileName || `${fallbackName}.mp4`,
    type: asset.mimeType || 'video/mp4',
  };
};
