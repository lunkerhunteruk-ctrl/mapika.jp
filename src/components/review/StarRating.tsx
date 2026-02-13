interface StarRatingProps {
  rating: number;
  onChange?: (rating: number) => void;
  size?: 'sm' | 'md' | 'lg';
  readonly?: boolean;
}

const SIZES = {
  sm: 'text-lg',
  md: 'text-2xl',
  lg: 'text-3xl',
};

export function StarRating({
  rating,
  onChange,
  size = 'md',
  readonly = false,
}: StarRatingProps) {
  const handleClick = (value: number) => {
    if (!readonly && onChange) {
      onChange(value);
    }
  };

  return (
    <div className={`flex gap-1 ${SIZES[size]}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => handleClick(star)}
          disabled={readonly}
          className={`
            transition-transform
            ${readonly ? 'cursor-default' : 'cursor-pointer hover:scale-110 active:scale-95'}
          `}
        >
          <span
            className={
              star <= rating ? 'text-yellow-400' : 'text-gray-300'
            }
          >
            ★
          </span>
        </button>
      ))}
    </div>
  );
}

export function RatingDisplay({
  rating,
  reviewCount,
}: {
  rating: number;
  reviewCount: number;
}) {
  return (
    <div className="flex items-center gap-2">
      <StarRating rating={Math.round(rating)} readonly size="sm" />
      <span className="text-gray-600 font-medium">{rating.toFixed(1)}</span>
      <span className="text-gray-400 text-sm">({reviewCount}件)</span>
    </div>
  );
}
