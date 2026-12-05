import React from 'react';
import { Tabs } from 'expo-router';

export default function TabsLayout() {
  return (
    <Tabs
      backBehavior="history"
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'الرادار' }} />
      <Tabs.Screen name="trips" options={{ title: 'مشاويري' }} />
      <Tabs.Screen name="wallet" options={{ title: 'المحفظة' }} />
      <Tabs.Screen name="settings" options={{ title: 'الإعدادات' }} />
    </Tabs>
  );
}
