import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LocationPickerModal } from '../../components/LocationPickerModal';
import { useAddressStore } from '../../store/addressStore';

export default function AddressPickerScreen() {
  const router = useRouter();
  const { id, mandatory } = useLocalSearchParams<{ id?: string; mandatory?: string }>();
  const { addresses } = useAddressStore();

  const editingAddress = id ? addresses.find((a) => a.id === id) || null : null;

  const handleClose = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/addresses' as any);
    }
  };

  return (
    <LocationPickerModal
      visible={true}
      embedded={true}
      mandatory={mandatory === '1'}
      editingAddress={editingAddress}
      onClose={handleClose}
    />
  );
}
