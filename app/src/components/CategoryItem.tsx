import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, withSpring, useSharedValue } from 'react-native-reanimated';
import { FoodCategory } from '../types/models';
import { useTheme } from '../hooks/use-theme';
import { normalizeMediaUrl } from '../utils/media';

interface CategoryItemProps {
  category: FoodCategory;
  isSelected?: boolean;
  onPress?: () => void;
}

export const CategoryItem: React.FC<CategoryItemProps & { index: number }> = React.memo(
  ({ category, isSelected, onPress }) => {
    const theme = useTheme();
    const scale = useSharedValue(1);
    const animatedStyle = useAnimatedStyle(() => ({
      transform: [{ scale: scale.value }],
    }));

    const imageUri = normalizeMediaUrl(category.image);

    return (
      <Pressable
        style={styles.container}
        onPress={onPress}
        onPressIn={() => (scale.value = withSpring(0.94))}
        onPressOut={() => (scale.value = withSpring(1))}
      >
        <Animated.View
          style={[
            styles.imageContainer,
            {
              backgroundColor: isSelected ? theme.primaryLight : theme.backgroundElement,
              borderColor: isSelected ? theme.primary : theme.borderSubtle,
              borderWidth: isSelected ? 1.5 : 1,
            },
            animatedStyle,
          ]}
        >
          <Image
            source={{ uri: imageUri }}
            placeholder={category.imageBlurhash ? { blurhash: category.imageBlurhash } : undefined}
            style={styles.image}
            contentFit="cover"
            cachePolicy="memory-disk"
            priority="high"
            recyclingKey={category.id}
            transition={150}
          />
        </Animated.View>
        <Text
          style={[
            styles.name,
            { color: isSelected ? theme.primary : theme.text },
            isSelected && styles.nameSelected,
          ]}
          numberOfLines={1}
        >
          {category.name}
        </Text>
      </Pressable>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginRight: 14,
    gap: 6,
    width: 72,
  },
  imageContainer: {
    width: 64,
    height: 64,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  name: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  nameSelected: {
    fontFamily: 'Tajawal_700Bold',
  },
});
