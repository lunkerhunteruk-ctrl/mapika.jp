/**
 * 物件サイズ別の写真枚数設定
 */

export type PropertySizeType = '1R' | '1LDK' | '2LDK' | '3LDK' | '4LDK';

export type PhotoSection = 'bathroom' | 'kitchen' | 'living' | 'bedroom' | 'entrance';

export interface PhotoSectionConfig {
  id: PhotoSection;
  label: string;
  labelShort: string;
  icon: string;
  requiredPhotos: number;
  descriptions: string[];
}

export interface PropertyPhotoConfig {
  sizeType: PropertySizeType;
  sizeLabel: string;
  sections: PhotoSectionConfig[];
  totalPhotos: number;
}

// 各セクションのベース設定
const sectionBase: Record<PhotoSection, { label: string; labelShort: string; icon: string }> = {
  bathroom: { label: '浴室・トイレ', labelShort: '浴室', icon: '🚿' },
  kitchen: { label: 'キッチン・ダイニング', labelShort: 'キッチン', icon: '🍳' },
  living: { label: 'リビング', labelShort: 'リビング', icon: '🛋️' },
  bedroom: { label: 'ベッドルーム', labelShort: '寝室', icon: '🛏️' },
  entrance: { label: '内玄関', labelShort: '玄関', icon: '🚪' },
};

// 撮影説明文
const photoDescriptions: Record<PhotoSection, string[]> = {
  bathroom: [
    '浴槽+シャワー全体',
    'シャワー+床の詳細',
    '便器+床',
    '洗面台+鏡',
    '2つ目のトイレ/洗面',
  ],
  kitchen: [
    'シンク周り',
    'コンロ+換気扇',
    '冷蔵庫周り',
    'ダイニング全体',
  ],
  living: [
    '部屋全体（入口から）',
    '部屋全体（窓側から）',
    '床のアップ',
    'TV周り/窓',
  ],
  bedroom: [
    '寝室A全体',
    '寝室B全体',
    '寝室C全体',
    '寝室D全体',
  ],
  entrance: [
    '玄関+靴箱',
    '廊下+階段',
  ],
};

// 物件サイズ別の写真枚数設定
export const PHOTO_REQUIREMENTS: Record<PropertySizeType, PropertyPhotoConfig> = {
  '1R': {
    sizeType: '1R',
    sizeLabel: '1R/1K',
    totalPhotos: 6,
    sections: [
      {
        id: 'bathroom',
        ...sectionBase.bathroom,
        requiredPhotos: 2,
        descriptions: photoDescriptions.bathroom.slice(0, 2),
      },
      {
        id: 'kitchen',
        ...sectionBase.kitchen,
        requiredPhotos: 1,
        descriptions: photoDescriptions.kitchen.slice(0, 1),
      },
      {
        id: 'living',
        ...sectionBase.living,
        requiredPhotos: 2,
        descriptions: photoDescriptions.living.slice(0, 2),
      },
      // ベッドルームはリビングに含む
      {
        id: 'entrance',
        ...sectionBase.entrance,
        requiredPhotos: 1,
        descriptions: photoDescriptions.entrance.slice(0, 1),
      },
    ],
  },
  '1LDK': {
    sizeType: '1LDK',
    sizeLabel: '1LDK/2K',
    totalPhotos: 9,
    sections: [
      {
        id: 'bathroom',
        ...sectionBase.bathroom,
        requiredPhotos: 3,
        descriptions: photoDescriptions.bathroom.slice(0, 3),
      },
      {
        id: 'kitchen',
        ...sectionBase.kitchen,
        requiredPhotos: 2,
        descriptions: photoDescriptions.kitchen.slice(0, 2),
      },
      {
        id: 'living',
        ...sectionBase.living,
        requiredPhotos: 2,
        descriptions: photoDescriptions.living.slice(0, 2),
      },
      {
        id: 'bedroom',
        ...sectionBase.bedroom,
        requiredPhotos: 1,
        descriptions: photoDescriptions.bedroom.slice(0, 1),
      },
      {
        id: 'entrance',
        ...sectionBase.entrance,
        requiredPhotos: 1,
        descriptions: photoDescriptions.entrance.slice(0, 1),
      },
    ],
  },
  '2LDK': {
    sizeType: '2LDK',
    sizeLabel: '2LDK/3K',
    totalPhotos: 11,
    sections: [
      {
        id: 'bathroom',
        ...sectionBase.bathroom,
        requiredPhotos: 3,
        descriptions: photoDescriptions.bathroom.slice(0, 3),
      },
      {
        id: 'kitchen',
        ...sectionBase.kitchen,
        requiredPhotos: 2,
        descriptions: photoDescriptions.kitchen.slice(0, 2),
      },
      {
        id: 'living',
        ...sectionBase.living,
        requiredPhotos: 3,
        descriptions: photoDescriptions.living.slice(0, 3),
      },
      {
        id: 'bedroom',
        ...sectionBase.bedroom,
        requiredPhotos: 2,
        descriptions: photoDescriptions.bedroom.slice(0, 2),
      },
      {
        id: 'entrance',
        ...sectionBase.entrance,
        requiredPhotos: 1,
        descriptions: photoDescriptions.entrance.slice(0, 1),
      },
    ],
  },
  '3LDK': {
    sizeType: '3LDK',
    sizeLabel: '3LDK',
    totalPhotos: 14,
    sections: [
      {
        id: 'bathroom',
        ...sectionBase.bathroom,
        requiredPhotos: 4,
        descriptions: photoDescriptions.bathroom.slice(0, 4),
      },
      {
        id: 'kitchen',
        ...sectionBase.kitchen,
        requiredPhotos: 3,
        descriptions: photoDescriptions.kitchen.slice(0, 3),
      },
      {
        id: 'living',
        ...sectionBase.living,
        requiredPhotos: 3,
        descriptions: photoDescriptions.living.slice(0, 3),
      },
      {
        id: 'bedroom',
        ...sectionBase.bedroom,
        requiredPhotos: 3,
        descriptions: photoDescriptions.bedroom.slice(0, 3),
      },
      {
        id: 'entrance',
        ...sectionBase.entrance,
        requiredPhotos: 1,
        descriptions: photoDescriptions.entrance.slice(0, 1),
      },
    ],
  },
  '4LDK': {
    sizeType: '4LDK',
    sizeLabel: '4LDK以上',
    totalPhotos: 19,
    sections: [
      {
        id: 'bathroom',
        ...sectionBase.bathroom,
        requiredPhotos: 5,
        descriptions: photoDescriptions.bathroom,
      },
      {
        id: 'kitchen',
        ...sectionBase.kitchen,
        requiredPhotos: 4,
        descriptions: photoDescriptions.kitchen,
      },
      {
        id: 'living',
        ...sectionBase.living,
        requiredPhotos: 4,
        descriptions: photoDescriptions.living,
      },
      {
        id: 'bedroom',
        ...sectionBase.bedroom,
        requiredPhotos: 4,
        descriptions: photoDescriptions.bedroom,
      },
      {
        id: 'entrance',
        ...sectionBase.entrance,
        requiredPhotos: 2,
        descriptions: photoDescriptions.entrance,
      },
    ],
  },
};

/**
 * Airbnbの部屋数から物件サイズタイプを判定
 */
export function getPropertySizeType(bedrooms: number | null): PropertySizeType {
  if (bedrooms === null || bedrooms === 0) return '1R';
  if (bedrooms === 1) return '1LDK';
  if (bedrooms === 2) return '2LDK';
  if (bedrooms === 3) return '3LDK';
  return '4LDK';
}

/**
 * 物件サイズに応じた写真設定を取得
 */
export function getPhotoConfig(sizeType: PropertySizeType): PropertyPhotoConfig {
  return PHOTO_REQUIREMENTS[sizeType];
}
