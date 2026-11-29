import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

export interface PetManifestEntry {
  id: string;
  name: string;
  nameZh: string;
  nameMs: string;
  nameBm: string;
  folder: string;
  folderName: string;
  element: 'FIRE' | 'WATER' | 'NATURE' | 'LIGHT' | 'COSMIC' | 'EARTH';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  archetype:
    | 'CANINE'
    | 'FELINE'
    | 'BEAR'
    | 'DRAGON'
    | 'EQUINE'
    | 'AVIAN'
    | 'AQUATIC'
    | 'RABBIT'
    | 'DEER'
    | 'RODENT'
    | 'REPTILE'
    | 'MYTHIC';
  stages: number[];
}

export const RAW_63_PETS: Array<Omit<PetManifestEntry, 'name' | 'nameBm' | 'folder' | 'folderName' | 'stages'>> = [
  { id: 'pet_01', nameZh: '小柴犬', nameMs: 'Shiba Inu', element: 'EARTH', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#B45309', archetype: 'CANINE' },
  { id: 'pet_02', nameZh: '橘猫', nameMs: 'Kucing Oren', element: 'FIRE', primaryColor: '#FB923C', secondaryColor: '#FFEDD5', accentColor: '#C2410C', archetype: 'FELINE' },
  { id: 'pet_03', nameZh: '熊猫', nameMs: 'Panda Comel', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#ECFDF5', accentColor: '#047857', archetype: 'BEAR' },
  { id: 'pet_04', nameZh: '九尾狐', nameMs: 'Rubah Ekor Sembilan', element: 'COSMIC', primaryColor: '#EC4899', secondaryColor: '#FCE7F3', accentColor: '#9D174D', archetype: 'CANINE' },
  { id: 'pet_05', nameZh: '金龙', nameMs: 'Naga Emas', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#A16207', archetype: 'DRAGON' },
  { id: 'pet_06', nameZh: '独角兽', nameMs: 'Unicorn Pelangi', element: 'LIGHT', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8', archetype: 'EQUINE' },
  { id: 'pet_07', nameZh: '小企鹅', nameMs: 'Penguin Artik', element: 'WATER', primaryColor: '#0EA5E9', secondaryColor: '#E0F2FE', accentColor: '#0369A1', archetype: 'AVIAN' },
  { id: 'pet_08', nameZh: '白兔', nameMs: 'Arnab Salji', element: 'LIGHT', primaryColor: '#F472B6', secondaryColor: '#FDF2F8', accentColor: '#BE185D', archetype: 'RABBIT' },
  { id: 'pet_09', nameZh: '小狮子', nameMs: 'Singa Diraja', element: 'FIRE', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#9A3412', archetype: 'FELINE' },
  { id: 'pet_10', nameZh: '小老虎', nameMs: 'Harimau Malaya', element: 'FIRE', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E', archetype: 'FELINE' },
  { id: 'pet_11', nameZh: '考拉', nameMs: 'Koala Rimba', element: 'NATURE', primaryColor: '#64748B', secondaryColor: '#F1F5F9', accentColor: '#334155', archetype: 'BEAR' },
  { id: 'pet_12', nameZh: '小海豚', nameMs: 'Lumba-Lumba Biru', element: 'WATER', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490', archetype: 'AQUATIC' },
  { id: 'pet_13', nameZh: '凤凰', nameMs: 'Burung Phoenix', element: 'FIRE', primaryColor: '#EF4444', secondaryColor: '#FEE2E2', accentColor: '#991B1B', archetype: 'AVIAN' },
  { id: 'pet_14', nameZh: '猫头鹰', nameMs: 'Burung Hantu Bijak', element: 'COSMIC', primaryColor: '#8B5CF6', secondaryColor: '#EDE9FE', accentColor: '#5B21B6', archetype: 'AVIAN' },
  { id: 'pet_15', nameZh: '小鹿', nameMs: 'Rusa Hutan', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#065F46', archetype: 'DEER' },
  { id: 'pet_16', nameZh: '松鼠', nameMs: 'Tupai Lincah', element: 'EARTH', primaryColor: '#D97706', secondaryColor: '#FEF3C7', accentColor: '#78350F', archetype: 'RODENT' },
  { id: 'pet_17', nameZh: '小刺猬', nameMs: 'Landak Kecil', element: 'EARTH', primaryColor: '#A16207', secondaryColor: '#FEF9C3', accentColor: '#713F12', archetype: 'RODENT' },
  { id: 'pet_18', nameZh: '小象', nameMs: 'Gajah Borneo', element: 'EARTH', primaryColor: '#3B82F6', secondaryColor: '#DBEAFE', accentColor: '#1E40AF', archetype: 'BEAR' },
  { id: 'pet_19', nameZh: '长颈鹿', nameMs: 'Zirafah Savana', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E', archetype: 'DEER' },
  { id: 'pet_20', nameZh: '小浣熊', nameMs: 'Rakun Pintar', element: 'EARTH', primaryColor: '#6366F1', secondaryColor: '#E0E7FF', accentColor: '#3730A3', archetype: 'CANINE' },
  { id: 'pet_21', nameZh: '水獭', nameMs: 'Memerang Sungai', element: 'WATER', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#115E59', archetype: 'AQUATIC' },
  { id: 'pet_22', nameZh: '小海豹', nameMs: 'Anjing Laut Salji', element: 'WATER', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0369A1', archetype: 'AQUATIC' },
  { id: 'pet_23', nameZh: '北极熊', nameMs: 'Beruang Kutub', element: 'WATER', primaryColor: '#0EA5E9', secondaryColor: '#F0F9FF', accentColor: '#075985', archetype: 'BEAR' },
  { id: 'pet_24', nameZh: '棕熊', nameMs: 'Beruang Madu', element: 'EARTH', primaryColor: '#B45309', secondaryColor: '#FEF3C7', accentColor: '#78350F', archetype: 'BEAR' },
  { id: 'pet_25', nameZh: '羊驼', nameMs: 'Alpaca Awan', element: 'LIGHT', primaryColor: '#EC4899', secondaryColor: '#FCE7F3', accentColor: '#9D174D', archetype: 'DEER' },
  { id: 'pet_26', nameZh: '小绵羊', nameMs: 'Biri-Biri Gebu', element: 'LIGHT', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8', archetype: 'DEER' },
  { id: 'pet_27', nameZh: '哈士奇', nameMs: 'Husky Siberia', element: 'WATER', primaryColor: '#3B82F6', secondaryColor: '#DBEAFE', accentColor: '#1E3A8A', archetype: 'CANINE' },
  { id: 'pet_28', nameZh: '金毛犬', nameMs: 'Golden Retriever', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#854D0E', archetype: 'CANINE' },
  { id: 'pet_29', nameZh: '布偶猫', nameMs: 'Kucing Ragdoll', element: 'COSMIC', primaryColor: '#C084FC', secondaryColor: '#F3E8FF', accentColor: '#6B21A8', archetype: 'FELINE' },
  { id: 'pet_30', nameZh: '三花猫', nameMs: 'Kucing Calico', element: 'FIRE', primaryColor: '#FB923C', secondaryColor: '#FFEDD5', accentColor: '#9A3412', archetype: 'FELINE' },
  { id: 'pet_31', nameZh: '仓鼠', nameMs: 'Hamster Emas', element: 'EARTH', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#B45309', archetype: 'RODENT' },
  { id: 'pet_32', nameZh: '龙猫', nameMs: 'Chinchilla Bintang', element: 'COSMIC', primaryColor: '#818CF8', secondaryColor: '#E0E7FF', accentColor: '#3730A3', archetype: 'RODENT' },
  { id: 'pet_33', nameZh: '小恐龙', nameMs: 'Dino Comel', element: 'NATURE', primaryColor: '#22C55E', secondaryColor: '#DCFCE7', accentColor: '#166534', archetype: 'REPTILE' },
  { id: 'pet_34', nameZh: '翼龙', nameMs: 'Pterodactyl Langit', element: 'COSMIC', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#155E75', archetype: 'DRAGON' },
  { id: 'pet_35', nameZh: '小青蛙', nameMs: 'Katak Zamrud', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#065F46', archetype: 'REPTILE' },
  { id: 'pet_36', nameZh: '小乌龟', nameMs: 'Penyu Kristal', element: 'WATER', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#115E59', archetype: 'REPTILE' },
  { id: 'pet_37', nameZh: '小鲸鱼', nameMs: 'Paus Bintang', element: 'WATER', primaryColor: '#2563EB', secondaryColor: '#DBEAFE', accentColor: '#1E3A8A', archetype: 'AQUATIC' },
  { id: 'pet_38', nameZh: '小章鱼', nameMs: 'Sotong Karang', element: 'WATER', primaryColor: '#F43F5E', secondaryColor: '#FFE4E6', accentColor: '#9F1239', archetype: 'AQUATIC' },
  { id: 'pet_39', nameZh: '蝴蝶仙子', nameMs: 'Rama-Rama Pelangi', element: 'NATURE', primaryColor: '#D946EF', secondaryColor: '#FAE8FF', accentColor: '#86198F', archetype: 'AVIAN' },
  { id: 'pet_40', nameZh: '小蜜蜂', nameMs: 'Lebah Rajin', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#854D0E', archetype: 'AVIAN' },
  { id: 'pet_41', nameZh: '孔雀', nameMs: 'Merak Diraja', element: 'COSMIC', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490', archetype: 'AVIAN' },
  { id: 'pet_42', nameZh: '天鹅', nameMs: 'Angsa Berlian', element: 'LIGHT', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0369A1', archetype: 'AVIAN' },
  { id: 'pet_43', nameZh: '鹦鹉', nameMs: 'Nuri Pelangi', element: 'FIRE', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#9A3412', archetype: 'AVIAN' },
  { id: 'pet_44', nameZh: '雪豹', nameMs: 'Harimau Bintang Salji', element: 'COSMIC', primaryColor: '#6366F1', secondaryColor: '#E0E7FF', accentColor: '#3730A3', archetype: 'FELINE' },
  { id: 'pet_45', nameZh: '麒麟', nameMs: 'Qilin Kayangan', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E', archetype: 'MYTHIC' },
  { id: 'pet_46', nameZh: '小火龙', nameMs: 'Naga Api', element: 'FIRE', primaryColor: '#EF4444', secondaryColor: '#FEE2E2', accentColor: '#991B1B', archetype: 'DRAGON' },
  { id: 'pet_47', nameZh: '冰晶龙', nameMs: 'Naga Ais Kristal', element: 'WATER', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0284C7', archetype: 'DRAGON' },
  { id: 'pet_48', nameZh: '森林灵鹿', nameMs: 'Rusa Rohani Hutan', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#047857', archetype: 'DEER' },
  { id: 'pet_49', nameZh: '星云猫', nameMs: 'Kucing Nebula', element: 'COSMIC', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8', archetype: 'FELINE' },
  { id: 'pet_50', nameZh: '闪电狼', nameMs: 'Serigala Halilintar', element: 'LIGHT', primaryColor: '#FACC15', secondaryColor: '#FEF9C3', accentColor: '#A16207', archetype: 'CANINE' },
  { id: 'pet_51', nameZh: '珊瑚海马', nameMs: 'Kuda Laut Karang', element: 'WATER', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490', archetype: 'AQUATIC' },
  { id: 'pet_52', nameZh: '翡翠灵狐', nameMs: 'Rubah Zamrud', element: 'NATURE', primaryColor: '#34D399', secondaryColor: '#D1FAE5', accentColor: '#059669', archetype: 'CANINE' },
  { id: 'pet_53', nameZh: '玄武神龟', nameMs: 'Kura-Kura Legenda', element: 'EARTH', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#0F766E', archetype: 'REPTILE' },
  { id: 'pet_54', nameZh: '白虎战神', nameMs: 'Harimau Putih Sakti', element: 'LIGHT', primaryColor: '#94A3B8', secondaryColor: '#F8FAFC', accentColor: '#334155', archetype: 'FELINE' },
  { id: 'pet_55', nameZh: '朱雀神鸟', nameMs: 'Burung Vermilion', element: 'FIRE', primaryColor: '#F43F5E', secondaryColor: '#FFE4E6', accentColor: '#BE123C', archetype: 'AVIAN' },
  { id: 'pet_56', nameZh: '青龙圣兽', nameMs: 'Naga Biru Timur', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#047857', archetype: 'DRAGON' },
  { id: 'pet_57', nameZh: '柯基犬', nameMs: 'Corgi Diraja', element: 'EARTH', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#C2410C', archetype: 'CANINE' },
  { id: 'pet_58', nameZh: '萨摩耶', nameMs: 'Samoyed Senyum', element: 'LIGHT', primaryColor: '#38BDF8', secondaryColor: '#F0F9FF', accentColor: '#0284C7', archetype: 'CANINE' },
  { id: 'pet_59', nameZh: '小羊肖恩', nameMs: 'Kambing Bintang', element: 'NATURE', primaryColor: '#84CC16', secondaryColor: '#ECFCCB', accentColor: '#3F6212', archetype: 'DEER' },
  { id: 'pet_60', nameZh: '蜜袋鼯', nameMs: 'Sugar Glider', element: 'COSMIC', primaryColor: '#818CF8', secondaryColor: '#E0E7FF', accentColor: '#4338CA', archetype: 'RODENT' },
  { id: 'pet_61', nameZh: '水豚卡皮巴拉', nameMs: 'Capybara Tenang', element: 'EARTH', primaryColor: '#D97706', secondaryColor: '#FEF3C7', accentColor: '#92400E', archetype: 'RODENT' },
  { id: 'pet_62', nameZh: '美西螈六角恐龙', nameMs: 'Axolotl Merah Jambu', element: 'WATER', primaryColor: '#F472B6', secondaryColor: '#FCE7F3', accentColor: '#DB2777', archetype: 'AQUATIC' },
  { id: 'pet_63', nameZh: '天马珀伽索斯', nameMs: 'Pegasus Kayangan', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF9C3', accentColor: '#B45309', archetype: 'EQUINE' },
];

function build3DPetSvg(pet: PetManifestEntry, stage: number): string {
  // Progressive growth scale & accessories from Stage 1 (Hatchling) to Stage 10 (Ultimate Crown Form)
  const bodyScale = 0.72 + stage * 0.031; // 0.75 at Lv.1 -> 1.03 at Lv.10
  const hasEggShellBase = stage === 1;
  const hasCheekStars = stage >= 3;
  const hasChestGem = stage >= 4;
  const hasElementalAura = stage >= 5;
  const hasWings = stage >= 6 || pet.archetype === 'AVIAN' || pet.archetype === 'DRAGON';
  const wingScale = stage >= 9 ? 1.25 : stage >= 7 ? 1.05 : 0.82;
  const hasHaloRing = stage >= 7;
  const hasRoyalCape = stage >= 8;
  const hasFloatingOrbs = stage >= 9;
  const hasGoldenCrown = stage === 10;

  // Species-specific ear/horn/fin SVG shapes
  let headFeatures = '';
  if (pet.archetype === 'CANINE' || pet.archetype === 'FELINE') {
    headFeatures = `
      <!-- 3D Pointed Ears -->
      <path d="M 92 108 L 70 46 L 126 78 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M 94 98 L 79 58 L 118 80 Z" fill="url(#innerEarGrad)"/>
      <path d="M 228 108 L 250 46 L 194 78 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M 226 98 L 241 58 L 202 80 Z" fill="url(#innerEarGrad)"/>
    `;
  } else if (pet.archetype === 'RABBIT') {
    headFeatures = `
      <!-- Long 3D Bunny Ears -->
      <ellipse cx="112" cy="54" rx="18" ry="44" transform="rotate(-12 112 54)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3"/>
      <ellipse cx="112" cy="56" rx="10" ry="32" transform="rotate(-12 112 56)" fill="url(#innerEarGrad)"/>
      <ellipse cx="208" cy="54" rx="18" ry="44" transform="rotate(12 208 54)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3"/>
      <ellipse cx="208" cy="56" rx="10" ry="32" transform="rotate(12 208 56)" fill="url(#innerEarGrad)"/>
    `;
  } else if (pet.archetype === 'BEAR' || pet.archetype === 'RODENT') {
    headFeatures = `
      <!-- Round 3D Bear/Rodent Ears -->
      <circle cx="92" cy="76" r="26" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3"/>
      <circle cx="92" cy="76" r="15" fill="url(#innerEarGrad)"/>
      <circle cx="228" cy="76" r="26" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3"/>
      <circle cx="228" cy="76" r="15" fill="url(#innerEarGrad)"/>
    `;
  } else if (pet.archetype === 'DRAGON' || pet.archetype === 'MYTHIC') {
    headFeatures = `
      <!-- 3D Golden Dragon Horns & Ears -->
      <path d="M 105 78 C 80 42, 65 28, 86 20 C 102 28, 118 52, 125 72 Z" fill="url(#goldGrad)" stroke="#B45309" stroke-width="2.5"/>
      <path d="M 215 78 C 240 42, 255 28, 234 20 C 218 28, 202 52, 195 72 Z" fill="url(#goldGrad)" stroke="#B45309" stroke-width="2.5"/>
      <path d="M 88 102 L 58 82 L 96 122 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
      <path d="M 232 102 L 262 82 L 224 122 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
    `;
  } else if (pet.archetype === 'EQUINE') {
    headFeatures = `
      <!-- Unicorn / Pegasus Spiral Horn & Ears -->
      <path d="M 98 92 L 76 52 L 122 78 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
      <path d="M 222 92 L 244 52 L 198 78 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
      <polygon points="160,16 146,78 174,78" fill="url(#goldGrad)" stroke="#B45309" stroke-width="2.5"/>
    `;
  } else if (pet.archetype === 'DEER') {
    headFeatures = `
      <!-- 3D Antlers & Ears -->
      <path d="M 116 74 L 94 30 M 103 48 L 82 44 M 108 38 L 122 26" stroke="url(#goldGrad)" stroke-width="8" stroke-linecap="round"/>
      <path d="M 204 74 L 226 30 M 217 48 L 238 44 M 212 38 L 198 26" stroke="url(#goldGrad)" stroke-width="8" stroke-linecap="round"/>
      <ellipse cx="88" cy="92" rx="18" ry="10" transform="rotate(-25 88 92)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2"/>
      <ellipse cx="232" cy="92" rx="18" ry="10" transform="rotate(25 232 92)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="2"/>
    `;
  } else if (pet.archetype === 'AVIAN') {
    headFeatures = `
      <!-- 3D Feathered Crest -->
      <path d="M 160 32 C 145 48, 148 68, 160 76 C 172 68, 175 48, 160 32 Z" fill="url(#goldGrad)"/>
      <path d="M 144 42 C 132 56, 138 72, 152 78 Z" fill="url(#bodyGrad)"/>
      <path d="M 176 42 C 188 56, 182 72, 168 78 Z" fill="url(#bodyGrad)"/>
    `;
  } else {
    // AQUATIC / REPTILE
    headFeatures = `
      <!-- 3D Dorsal Crest & Side Fins -->
      <path d="M 85 112 C 52 92, 48 128, 86 138 Z" fill="url(#innerEarGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
      <path d="M 235 112 C 268 92, 272 128, 234 138 Z" fill="url(#innerEarGrad)" stroke="${pet.accentColor}" stroke-width="2.5"/>
      <path d="M 160 44 C 146 62, 150 74, 160 78 C 170 74, 174 62, 160 44 Z" fill="url(#goldGrad)"/>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="320" height="320">
    <defs>
      <!-- 3D Volumetric Sphere Body Lighting -->
      <radialGradient id="bodyGrad" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stop-color="${pet.secondaryColor}" />
        <stop offset="42%" stop-color="${pet.primaryColor}" />
        <stop offset="88%" stop-color="${pet.accentColor}" />
        <stop offset="100%" stop-color="#0f172a" stop-opacity="0.92" />
      </radialGradient>

      <!-- Soft 3D Belly Gradient -->
      <radialGradient id="bellyGrad" cx="45%" cy="35%" r="65%">
        <stop offset="0%" stop-color="#FFFFFF" />
        <stop offset="65%" stop-color="${pet.secondaryColor}" />
        <stop offset="100%" stop-color="${pet.primaryColor}" stop-opacity="0.7" />
      </radialGradient>

      <!-- Inner Ear / Blush Gradient -->
      <linearGradient id="innerEarGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FDA4AF" />
        <stop offset="100%" stop-color="#E11D48" />
      </linearGradient>

      <!-- Royal Gold 3D Gradient -->
      <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FEF08A" />
        <stop offset="45%" stop-color="#F59E0B" />
        <stop offset="100%" stop-color="#B45309" />
      </linearGradient>

      <!-- Crystal Cyan / Magic Wing Gradient -->
      <linearGradient id="wingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95" />
        <stop offset="50%" stop-color="${pet.secondaryColor}" stop-opacity="0.88" />
        <stop offset="100%" stop-color="${pet.primaryColor}" stop-opacity="0.82" />
      </linearGradient>

      <!-- Outer Evolution Glow -->
      <radialGradient id="auraGrad" cx="50%" cy="52%" r="48%">
        <stop offset="0%" stop-color="${pet.primaryColor}" stop-opacity="0.48" />
        <stop offset="65%" stop-color="${pet.secondaryColor}" stop-opacity="0.18" />
        <stop offset="100%" stop-color="${pet.primaryColor}" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Elemental Aura for Stage 5+ -->
    ${
      hasElementalAura
        ? `<circle cx="160" cy="168" r="${118 + stage * 2}" fill="url(#auraGrad)" />`
        : ''
    }

    <!-- Celestial Halo Ring for Stage 7+ -->
    ${
      hasHaloRing
        ? `<ellipse cx="160" cy="165" rx="132" ry="42" fill="none" stroke="url(#goldGrad)" stroke-width="${
            stage >= 9 ? '5' : '3'
          }" stroke-dasharray="14 8" transform="rotate(-14 160 165)" opacity="0.85" />`
        : ''
    }

    <g transform="translate(160, 175) scale(${bodyScale.toFixed(3)}) translate(-160, -175)">
      <!-- Royal Cape for Stage 8+ -->
      ${
        hasRoyalCape
          ? `<path d="M 96 168 L 58 258 C 118 276, 202 276, 262 258 L 224 168 Z" fill="#991B1B" stroke="url(#goldGrad)" stroke-width="4" />`
          : ''
      }

      <!-- 3D Wings for Stage 6+ or Winged Archetypes -->
      ${
        hasWings
          ? `<g transform="translate(160, 170) scale(${wingScale}) translate(-160, -170)">
              <path d="M 102 168 C 36 112, 16 146, 44 192 C 26 206, 48 232, 98 206 Z" fill="url(#wingGrad)" stroke="url(#goldGrad)" stroke-width="3" />
              <path d="M 218 168 C 284 112, 304 146, 276 192 C 294 206, 272 232, 222 206 Z" fill="url(#wingGrad)" stroke="url(#goldGrad)" stroke-width="3" />
            </g>`
          : ''
      }

      <!-- 3D Fluffy / Elemental Tail -->
      <path d="M 216 218 C 276 196, 286 144, 244 138 C 226 136, 224 176, 204 198 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />
      ${
        pet.id === 'pet_04' || stage >= 8
          ? `<path d="M 104 218 C 44 196, 34 144, 76 138 C 94 136, 96 176, 116 198 Z" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />`
          : ''
      }

      <!-- 3D Lower Body / Torso -->
      <ellipse cx="160" cy="212" rx="68" ry="58" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3.5" />
      <!-- 3D Soft Belly Patch -->
      <ellipse cx="160" cy="218" rx="46" ry="39" fill="url(#bellyGrad)" />

      <!-- 3D Paws / Feet -->
      <ellipse cx="118" cy="260" rx="22" ry="15" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />
      <ellipse cx="118" cy="262" rx="11" ry="7" fill="url(#bellyGrad)" />
      <ellipse cx="202" cy="260" rx="22" ry="15" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />
      <ellipse cx="202" cy="262" rx="11" ry="7" fill="url(#bellyGrad)" />

      <!-- 3D Cute Arms / Front Paws -->
      <ellipse cx="96" cy="196" rx="18" ry="14" transform="rotate(-24 96 196)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />
      <ellipse cx="224" cy="196" rx="18" ry="14" transform="rotate(24 224 196)" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3" />

      <!-- Chest Evolution Energy Gem (Stage 4+) -->
      ${
        hasChestGem
          ? `<polygon points="160,174 174,188 160,202 146,188" fill="url(#goldGrad)" stroke="#FFFFFF" stroke-width="2" />`
          : ''
      }

      <!-- Species Ears / Horns / Fins -->
      ${headFeatures}

      <!-- 3D Head Sphere -->
      <ellipse cx="160" cy="122" rx="72" ry="62" fill="url(#bodyGrad)" stroke="${pet.accentColor}" stroke-width="3.5" />

      <!-- 3D Specular Top Head Highlight (Gives Glossy 3D Vinyl/Clay Look) -->
      <ellipse cx="136" cy="84" rx="34" ry="16" transform="rotate(-14 136 84)" fill="#FFFFFF" opacity="0.42" />

      <!-- 3D Facial Muzzle / Snout Patch -->
      <ellipse cx="160" cy="138" rx="32" ry="22" fill="url(#bellyGrad)" />

      <!-- Glossy 3D Left Eye -->
      <circle cx="126" cy="118" r="15" fill="#0F172A" />
      <circle cx="126" cy="118" r="12" fill="#1E293B" />
      <circle cx="121" cy="112" r="5.5" fill="#FFFFFF" />
      <circle cx="131" cy="123" r="2.5" fill="#FFFFFF" opacity="0.85" />

      <!-- Glossy 3D Right Eye -->
      <circle cx="194" cy="118" r="15" fill="#0F172A" />
      <circle cx="194" cy="118" r="12" fill="#1E293B" />
      <circle cx="189" cy="112" r="5.5" fill="#FFFFFF" />
      <circle cx="199" cy="123" r="2.5" fill="#FFFFFF" opacity="0.85" />

      <!-- Rosy 3D Cheeks -->
      <ellipse cx="102" cy="134" rx="12" ry="7" fill="#FB7185" opacity="0.65" />
      <ellipse cx="218" cy="134" rx="12" ry="7" fill="#FB7185" opacity="0.65" />

      <!-- Nose / Beak & Happy Smile -->
      ${
        pet.archetype === 'AVIAN'
          ? `<polygon points="160,124 148,136 160,144 172,136" fill="url(#goldGrad)" stroke="#B45309" stroke-width="2" />`
          : `<ellipse cx="160" cy="130" rx="7" ry="5" fill="#0F172A" />
             <ellipse cx="158" cy="128.5" rx="2.5" ry="1.5" fill="#FFFFFF" opacity="0.8" />
             <path d="M 148 140 Q 160 150 172 140" fill="none" stroke="#0F172A" stroke-width="3.2" stroke-linecap="round" />`
      }

      <!-- Forehead Star Crest (Stage 3+) -->
      ${
        hasCheekStars
          ? `<polygon points="160,78 164,88 174,88 166,94 169,104 160,98 151,104 154,94 146,88 156,88" fill="url(#goldGrad)" />`
          : ''
      }

      <!-- Stage 1 Newly Hatched Cracked Eggshell Cradle Base -->
      ${
        hasEggShellBase
          ? `<path d="M 88 228 L 108 210 L 128 232 L 148 208 L 164 230 L 184 208 L 202 230 L 222 212 L 234 228 C 228 268, 92 268, 88 228 Z" fill="#FFFBEB" stroke="#F59E0B" stroke-width="3.5" />`
          : ''
      }

      <!-- Stage 10 Ultimate Royal Golden Crown -->
      ${
        hasGoldenCrown
          ? `<g transform="translate(0, -14)">
              <polygon points="116,70 124,26 144,50 160,18 176,50 196,26 204,70" fill="url(#goldGrad)" stroke="#FEF08A" stroke-width="3" stroke-linejoin="round" />
              <circle cx="124" cy="24" r="5" fill="#EF4444" />
              <circle cx="160" cy="16" r="6.5" fill="#38BDF8" />
              <circle cx="196" cy="24" r="5" fill="#10B981" />
            </g>`
          : ''
      }
    </g>

    <!-- Floating Elemental Orbs for Stage 9-10 -->
    ${
      hasFloatingOrbs
        ? `<circle cx="48" cy="108" r="10" fill="url(#goldGrad)" />
           <circle cx="272" cy="108" r="10" fill="url(#goldGrad)" />
           <circle cx="62" cy="238" r="7" fill="${pet.primaryColor}" />
           <circle cx="258" cy="238" r="7" fill="${pet.primaryColor}" />`
        : ''
    }
  </svg>`;
}

async function main() {
  const publicPetsDir = path.resolve(process.cwd(), 'public', 'pets');
  fs.mkdirSync(publicPetsDir, { recursive: true });

  const manifestEntries: PetManifestEntry[] = RAW_63_PETS.map((p) => {
    const folder = `${p.nameZh}十阶段图片`;
    return {
      ...p,
      name: p.nameZh,
      nameBm: p.nameMs,
      folder,
      folderName: folder,
      stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    };
  });

  // Write /public/pets/pets_manifest.json
  const manifestPath = path.join(publicPetsDir, 'pets_manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        version: '2.0',
        totalPets: manifestEntries.length,
        stagesPerPet: 10,
        pets: manifestEntries,
      },
      null,
      2
    ),
    'utf-8'
  );
  console.log(`Wrote manifest with ${manifestEntries.length} pets to ${manifestPath}`);

  // Generate all 63 x 10 = 630 transparent 3D .webp files
  const tasks: Array<() => Promise<void>> = [];
  for (const pet of manifestEntries) {
    const petDir = path.join(publicPetsDir, pet.folder);
    fs.mkdirSync(petDir, { recursive: true });
    for (let stage = 1; stage <= 10; stage++) {
      const outPath = path.join(petDir, `${stage}.webp`);
      tasks.push(async () => {
        const svg = build3DPetSvg(pet, stage);
        await sharp(Buffer.from(svg))
          .webp({ quality: 90, alphaQuality: 100 })
          .toFile(outPath);
      });
    }
  }

  // Also generate 3D Mystery Egg WebP images (/public/pets/egg_1.webp, egg_2.webp, egg_3.webp)
  const BATCH_SIZE = 35;
  for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
    const batch = tasks.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map((fn) => fn()));
  }

  console.log(`Successfully generated ${tasks.length} transparent 3D .webp pet illustrations!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
