import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';

export interface PickedMedia {
  uri: string;
  name: string;
  type: string;
  file?: File;
}

export async function capturePhotoCrossPlatform(): Promise<PickedMedia | null> {
  if (Platform.OS === 'web') {
    return pickImageCrossPlatform();
  }

  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;

  const res = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.8,
  });

  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const fileName = asset.fileName || `photo_${Date.now()}.jpg`;
  const mimeType = asset.mimeType || 'image/jpeg';

  return {
    uri: asset.uri,
    name: fileName,
    type: mimeType,
    file: (asset as any).file,
  };
}

export async function pickImageCrossPlatform(): Promise<PickedMedia | null> {
  if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;
  }

  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.85,
  });

  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const fileName = asset.fileName || `image_${Date.now()}.jpg`;
  const mimeType = asset.mimeType || 'image/jpeg';

  return {
    uri: asset.uri,
    name: fileName,
    type: mimeType,
    file: (asset as any).file,
  };
}

export async function pickFileCrossPlatform(): Promise<PickedMedia | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf', 'audio/*'],
    copyToCacheDirectory: true,
  });

  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const fileName = asset.name || `file_${Date.now()}`;
  const mimeType = asset.mimeType || 'application/octet-stream';

  return {
    uri: asset.uri,
    name: fileName,
    type: mimeType,
    file: (asset as any).file,
  };
}

export async function appendMediaToFormData(
  formData: FormData,
  fieldName: string,
  media: PickedMedia
): Promise<void> {
  if (Platform.OS === 'web') {
    if (media.file) {
      formData.append(fieldName, media.file, media.name);
      return;
    }
    const resp = await fetch(media.uri);
    const blob = await resp.blob();
    formData.append(fieldName, blob, media.name);
    return;
  }

  formData.append(fieldName, {
    uri: media.uri,
    name: media.name,
    type: media.type,
  } as any);
}
