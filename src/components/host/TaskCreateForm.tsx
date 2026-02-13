import { useState } from 'react';
import type { PricingModel } from '@/types';

interface TaskCreateFormProps {
  properties: Array<{ id: string; name: string }>;
  onSubmit: (data: TaskFormData) => void;
  onCancel: () => void;
}

export interface TaskFormData {
  propertyId: string;
  scheduledDate: string;
  checkoutTime: string;
  pricingModel: PricingModel;
  amount: number;
  estimatedHours: number;
  isEmergency: boolean;
  notes: string;
  requirements: {
    needsRestock: boolean;
    needsEmergencyResponse: boolean;
  };
}

export function TaskCreateForm({ properties, onSubmit, onCancel }: TaskCreateFormProps) {
  const [propertyId, setPropertyId] = useState(properties[0]?.id || '');
  const [scheduledDate, setScheduledDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [checkoutTime, setCheckoutTime] = useState('10:00');
  const [pricingModel, setPricingModel] = useState<PricingModel>('fixed');
  const [amount, setAmount] = useState(5000);
  const [estimatedHours, setEstimatedHours] = useState(2);
  const [isEmergency, setIsEmergency] = useState(false);
  const [notes, setNotes] = useState('');
  const [needsRestock, setNeedsRestock] = useState(false);
  const [needsEmergencyResponse, setNeedsEmergencyResponse] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!propertyId) {
      alert('物件を選択してください');
      return;
    }

    onSubmit({
      propertyId,
      scheduledDate,
      checkoutTime,
      pricingModel,
      amount,
      estimatedHours,
      isEmergency,
      notes,
      requirements: {
        needsRestock,
        needsEmergencyResponse,
      },
    });
  };

  const quickAmounts = pricingModel === 'fixed'
    ? [3000, 5000, 8000, 10000]
    : [1500, 2000, 2500, 3000];

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Property Selection */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          物件 <span className="text-red-500">*</span>
        </label>
        <select
          value={propertyId}
          onChange={(e) => setPropertyId(e.target.value)}
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00]"
        >
          {properties.length === 0 ? (
            <option value="">物件を先に登録してください</option>
          ) : (
            properties.map((prop) => (
              <option key={prop.id} value={prop.id}>
                {prop.name}
              </option>
            ))
          )}
        </select>
      </div>

      {/* Date & Time */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            清掃日
          </label>
          <input
            type="date"
            value={scheduledDate}
            onChange={(e) => setScheduledDate(e.target.value)}
            min={new Date().toISOString().split('T')[0]}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00]"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            チェックアウト
          </label>
          <select
            value={checkoutTime}
            onChange={(e) => setCheckoutTime(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00]"
          >
            {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00'].map((time) => (
              <option key={time} value={time}>{time}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Emergency Toggle */}
      <div
        onClick={() => setIsEmergency(!isEmergency)}
        className={`p-4 rounded-lg border-2 cursor-pointer transition-colors ${
          isEmergency
            ? 'border-red-500 bg-red-50'
            : 'border-gray-200 bg-gray-50 hover:border-gray-300'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className={`w-6 h-6 rounded-full flex items-center justify-center ${
            isEmergency ? 'bg-red-500' : 'bg-gray-300'
          }`}>
            {isEmergency && <span className="text-white text-sm">✓</span>}
          </div>
          <div>
            <p className={`font-medium ${isEmergency ? 'text-red-700' : 'text-gray-700'} flex items-center gap-1`}>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              緊急案件として募集
            </p>
            <p className="text-xs text-gray-500">
              地図上で赤く点滅し、優先的に表示されます
            </p>
          </div>
        </div>
      </div>

      {/* Pricing */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          報酬設定
        </label>
        <div className="flex gap-2 mb-3">
          <button
            type="button"
            onClick={() => setPricingModel('fixed')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${
              pricingModel === 'fixed'
                ? 'bg-emerald-500 text-white'
                : 'bg-gray-100 text-gray-700'
            }`}
          >
            固定報酬
          </button>
          <button
            type="button"
            onClick={() => setPricingModel('hourly')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${
              pricingModel === 'hourly'
                ? 'bg-emerald-500 text-white'
                : 'bg-gray-100 text-gray-700'
            }`}
          >
            時給制
          </button>
        </div>

        {/* Quick Amount Buttons */}
        <div className="flex gap-2 mb-3">
          {quickAmounts.map((amt) => (
            <button
              key={amt}
              type="button"
              onClick={() => setAmount(amt)}
              className={`flex-1 py-2 rounded-lg text-sm transition-colors ${
                amount === amt
                  ? 'bg-emerald-100 text-emerald-700 border-2 border-emerald-500'
                  : 'bg-gray-100 text-gray-600 border-2 border-transparent'
              }`}
            >
              ¥{amt.toLocaleString()}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-gray-500">¥</span>
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            min={1000}
            step={500}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00]"
          />
          <span className="text-gray-500">
            {pricingModel === 'hourly' ? '/時間' : ''}
          </span>
        </div>
      </div>

      {/* Estimated Hours */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          想定作業時間
        </label>
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={estimatedHours}
            onChange={(e) => setEstimatedHours(Number(e.target.value))}
            min={0.5}
            max={8}
            step={0.5}
            className="w-24 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00]"
          />
          <span className="text-gray-600">時間</span>
          <span className="text-gray-400 text-sm ml-2">
            (合計: ¥{(pricingModel === 'hourly' ? amount * estimatedHours : amount).toLocaleString()})
          </span>
        </div>
      </div>

      {/* Additional Requirements */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          追加オプション
        </label>
        <div className="space-y-2">
          <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100">
            <input
              type="checkbox"
              checked={needsRestock}
              onChange={(e) => setNeedsRestock(e.target.checked)}
              className="w-5 h-5 rounded text-emerald-500 focus:ring-[#00BF00]"
            />
            <div>
              <p className="text-gray-700">📦 消耗品補充</p>
              <p className="text-xs text-gray-500">補充対応可能なCrewのみ応募可</p>
            </div>
          </label>
          <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100">
            <input
              type="checkbox"
              checked={needsEmergencyResponse}
              onChange={(e) => setNeedsEmergencyResponse(e.target.checked)}
              className="w-5 h-5 rounded text-emerald-500 focus:ring-[#00BF00]"
            />
            <div>
              <p className="text-gray-700">🚗 緊急駆けつけ対応</p>
              <p className="text-xs text-gray-500">緊急時に対応可能なCrewのみ応募可</p>
            </div>
          </label>
        </div>
      </div>

      {/* Notes */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          備考・注意事項
        </label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="鍵の場所、特別な清掃指示など"
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#00BF00] resize-none"
        />
      </div>

      {/* Actions */}
      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="submit"
          disabled={!propertyId}
          className="flex-1 py-3 bg-emerald-500 text-white font-bold rounded-lg hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          募集を開始
        </button>
      </div>
    </form>
  );
}
