'use client';

import { useState } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';
import { QrCanvas } from '@/components/common/QrCanvas';
import { fmtAmount, type DealView } from './DealCard';

export function tonAmountToNano(s: string): string {
  const str = String(s ?? '0').trim();
  if (!/^\d+(\.\d+)?$/.test(str)) throw new Error('bad amount');
  const dot = str.indexOf('.');
  const intPart = dot === -1 ? str : str.slice(0, dot);
  let fracPart = dot === -1 ? '' : str.slice(dot + 1);
  if (fracPart.length > 9) fracPart = fracPart.slice(0, 9);
  while (fracPart.length < 9) fracPart += '0';
  const combined = (intPart + fracPart).replace(/^0+(?=\d)/, '');
  return combined === '' ? '0' : combined;
}

export function dealMemo(deal: DealView): string {
  return deal.memo || `gm:${deal.public_id}`;
}

function CopyBtn({ value }: { value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={`copy-btn${copied ? ' copied' : ''}`}
      onClick={() => {
        navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        }).catch(() => { /* clipboard unavailable */ });
      }}>
      {copied ? t('deal.pay.copied') : t('deal.pay.copy')}
    </button>
  );
}

export function DealPayBlock({ deal, txHash, onTxChange }: {
  deal: DealView; txHash: string; onTxChange: (v: string) => void;
}) {
  const { t } = useI18n();
  const memo = dealMemo(deal);
  let qrText = deal.seller_address;
  if (deal.chain === 'ton' && deal.seller_address) {
    try {
      qrText = `ton://transfer/${deal.seller_address}?amount=${tonAmountToNano(deal.amount)}&text=${encodeURIComponent(memo)}`;
    } catch { qrText = deal.seller_address; }
  }
  return (
    <div className="deal-pay-block">
      <div className="deal-pay-title">{t('deal.pay.title')}</div>
      <div className="deal-pay-amount">{fmtAmount(deal.amount)} {deal.asset_symbol}</div>
      <div className="deal-pay-qr"><QrCanvas value={qrText} size={160} /></div>
      <div className="deal-pay-address-row">
        <div className="deal-pay-address">{deal.seller_address || '—'}</div>
        {deal.seller_address && <CopyBtn value={deal.seller_address} />}
      </div>
      {deal.chain === 'ton' && (
        <div className="deal-pay-memo-block">
          <div className="deal-pay-memo-label">{t('deal.pay.memo')}</div>
          <div className="deal-pay-address-row">
            <div className="deal-pay-address mono">{memo}</div>
            <CopyBtn value={memo} />
          </div>
          <div className="deal-pay-memo-hint">{t('deal.pay.memo.hint')}</div>
        </div>
      )}
      <div className="field-group" style={{ marginTop: 12, marginBottom: 0 }}>
        <label className="field-lbl" htmlFor="d-tx-input">{t('deal.pay.txlbl')}</label>
        <input id="d-tx-input" className="raw-input mono" type="text" value={txHash}
          onChange={(e) => onTxChange(e.target.value)}
          placeholder={t('deal.pay.txph')} autoComplete="off" spellCheck={false} />
      </div>
    </div>
  );
}
export default DealPayBlock;
