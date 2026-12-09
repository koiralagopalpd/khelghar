import React from 'react';

interface ChautariLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ChautariLogoProps['size']>, string> = {
  sm: 'h-8 w-8 rounded-xl',
  md: 'h-10 w-10 rounded-2xl',
  lg: 'h-11 w-11 rounded-2xl',
  xl: 'h-24 w-24 rounded-[1.85rem]',
};

export const ChautariLogo: React.FC<ChautariLogoProps> = ({ size = 'md', className = '' }) => {
  const src = size === 'xl' ? '/icons/icon-512.png' : '/icons/icon-192.png';
  return (
    <img
      src={src}
      alt="G CHAUTARI"
      referrerPolicy="no-referrer"
      draggable={false}
      className={`shrink-0 select-none object-cover border border-emerald-400/25 bg-[#0A1420] shadow-lg ${SIZE_CLASSES[size]} ${className}`.trim()}
    />
  );
};
