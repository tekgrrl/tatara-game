import { useMemo, useState, type FormEvent } from 'react';
import type { GoodsId } from '@tatara/contracts';
import type { TradeOffer } from '../types';

export interface TradeMarketPanelProps {
  currentPlayerId: string | null;
  goodsInventory: Record<string, number>;
  trades: TradeOffer[];
  busy: boolean;
  onCreateTrade: (
    offerGood: GoodsId,
    offerAmount: number,
    requestGood: GoodsId,
    requestAmount: number,
  ) => Promise<boolean>;
  onAcceptTrade: (tradeId: string) => Promise<void>;
  onCancelTrade: (tradeId: string) => Promise<void>;
  onRefresh: () => void;
  onAnnounce: (message: string) => void;
}

const ALL_GOODS: readonly { id: GoodsId; label: string; eraHint: string }[] = [
  { id: 'lumber', label: 'Lumber', eraHint: 'Stone / Bronze' },
  { id: 'stone', label: 'Stone', eraHint: 'Stone / Bronze' },
  { id: 'dye', label: 'Dye', eraHint: 'Bronze Age' },
  { id: 'copper', label: 'Copper', eraHint: 'Bronze Age' },
  { id: 'clay', label: 'Clay', eraHint: 'Bronze Age' },
  { id: 'iron_sand', label: 'Iron Sand', eraHint: 'Iron Age' },
  { id: 'charcoal', label: 'Charcoal', eraHint: 'Iron Age' },
  { id: 'cloth', label: 'Cloth', eraHint: 'Iron Age' },
  { id: 'limestone', label: 'Limestone', eraHint: 'Iron Age' },
  { id: 'jewelry', label: 'Jewelry', eraHint: 'Iron Age' },
];

const GOOD_LABEL_MAP: Record<string, string> = Object.fromEntries(
  ALL_GOODS.map((g) => [g.id, g.label]),
);

function formatGoodName(id: string): string {
  return GOOD_LABEL_MAP[id] ?? id.replaceAll('_', ' ');
}

function describeTradeRatio(
  offerAmount: number,
  requestAmount: number,
): { text: string; badgeClass: string } {
  if (offerAmount <= 0 || requestAmount <= 0) {
    return { text: 'Invalid', badgeClass: 'badge badge-danger' };
  }
  const costPerUnit = requestAmount / offerAmount;
  const formattedRatio =
    offerAmount === requestAmount
      ? '1:1'
      : offerAmount > requestAmount
        ? `${Number((offerAmount / requestAmount).toFixed(2))}:1`
        : `1:${Number((requestAmount / offerAmount).toFixed(2))}`;

  if (costPerUnit < 0.9) {
    return { text: `${formattedRatio} Generous`, badgeClass: 'badge badge-ready' };
  }
  if (costPerUnit <= 1.5) {
    return { text: `${formattedRatio} Fair`, badgeClass: 'badge badge-info' };
  }
  return { text: `${formattedRatio} Steep`, badgeClass: 'badge badge-warning' };
}

export function TradeMarketPanel({
  currentPlayerId,
  goodsInventory,
  trades,
  busy,
  onCreateTrade,
  onAcceptTrade,
  onCancelTrade,
  onRefresh,
  onAnnounce,
}: TradeMarketPanelProps) {
  const defaultOfferGood: GoodsId = useMemo(() => {
    const owned = ALL_GOODS.find((g) => (goodsInventory[g.id] ?? 0) > 0);
    return owned ? owned.id : 'lumber';
  }, [goodsInventory]);

  const [offerGood, setOfferGood] = useState<GoodsId>(defaultOfferGood);
  const [offerAmount, setOfferAmount] = useState<number>(5);
  const [requestGood, setRequestGood] = useState<GoodsId>(
    defaultOfferGood === 'copper' ? 'lumber' : 'copper',
  );
  const [requestAmount, setRequestAmount] = useState<number>(5);
  const [formError, setFormError] = useState<string | null>(null);

  const openOffers = useMemo(() => trades.filter((t) => t.status === 'open'), [trades]);
  const pastOffers = useMemo(() => trades.filter((t) => t.status !== 'open'), [trades]);

  const ownedOfferQty = goodsInventory[offerGood] ?? 0;
  const previewRatio = describeTradeRatio(offerAmount, requestAmount);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    if (offerGood === requestGood) {
      const msg = 'Offer good and requested good must be different.';
      setFormError(msg);
      onAnnounce(`Trade form error: ${msg}`);
      return;
    }
    if (!Number.isInteger(offerAmount) || offerAmount < 1) {
      const msg = 'Offer amount must be a whole number of at least 1.';
      setFormError(msg);
      onAnnounce(`Trade form error: ${msg}`);
      return;
    }
    if (!Number.isInteger(requestAmount) || requestAmount < 1) {
      const msg = 'Request amount must be a whole number of at least 1.';
      setFormError(msg);
      onAnnounce(`Trade form error: ${msg}`);
      return;
    }
    if (ownedOfferQty < offerAmount) {
      const msg = `Not enough ${formatGoodName(offerGood)}. You have ${ownedOfferQty}, need ${offerAmount}.`;
      setFormError(msg);
      onAnnounce(`Trade form error: ${msg}`);
      return;
    }

    const ok = await onCreateTrade(offerGood, offerAmount, requestGood, requestAmount);
    if (ok) {
      setFormError(null);
    }
  }

  return (
    <section className="trade-layout" aria-label="Goods Trade Market">
      {/* Goods Inventory Strip */}
      <article className="card trade-full-row" aria-labelledby="goods-inventory-heading">
        <div className="panel-header-row">
          <div>
            <h2 id="goods-inventory-heading" className="card-title" style={{ marginBottom: '0.2rem' }}>
              Your Goods Storehouse
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Trade regional goods with neighbors to unlock Bronze Age and Iron Age technologies.
            </p>
          </div>
          <button type="button" className="btn" disabled={busy} onClick={onRefresh}>
            Refresh Market
          </button>
        </div>

        <ul className="goods-strip" aria-label="Owned goods inventory">
          {ALL_GOODS.map((good) => {
            const qty = goodsInventory[good.id] ?? 0;
            return (
              <li
                key={good.id}
                className={`goods-pill ${qty > 0 ? 'goods-pill-owned' : 'goods-pill-empty'}`}
              >
                <span className="goods-pill-name">{good.label}</span>
                <span className="goods-pill-qty" aria-label={`${qty} ${good.label}`}>
                  {qty.toLocaleString()}
                </span>
              </li>
            );
          })}
        </ul>
      </article>

      {/* Open Market Offers */}
      <article className="card" aria-labelledby="open-offers-heading">
        <h3 id="open-offers-heading" className="card-title">
          Open Market Offers ({openOffers.length})
        </h3>
        {openOffers.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No open offers right now. Post an offer or run <strong>Dev Tick (+1h)</strong> to let
            neighbors list surplus goods.
          </p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Trader</th>
                  <th scope="col">Offers</th>
                  <th scope="col">Requests</th>
                  <th scope="col">Ratio</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {openOffers.map((offer) => {
                  const isOwn = offer.creatorPlayerId === currentPlayerId;
                  const haveRequestQty = goodsInventory[offer.requestGood] ?? 0;
                  const canAfford = haveRequestQty >= offer.requestAmount;
                  const ratio = describeTradeRatio(offer.offerAmount, offer.requestAmount);

                  return (
                    <tr key={offer.id} className={isOwn ? 'row-highlight' : undefined}>
                      <td>
                        <strong>{offer.creatorName}</strong>
                        {isOwn && (
                          <>
                            {' '}
                            <span className="badge badge-info">You</span>
                          </>
                        )}
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          {offer.creatorCityName}
                        </div>
                      </td>
                      <td>
                        <strong>{offer.offerAmount}</strong> {formatGoodName(offer.offerGood)}
                      </td>
                      <td>
                        <strong>{offer.requestAmount}</strong> {formatGoodName(offer.requestGood)}
                      </td>
                      <td>
                        <span className={ratio.badgeClass}>{ratio.text}</span>
                      </td>
                      <td>
                        {isOwn ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void onCancelTrade(offer.id)}
                          >
                            Cancel &amp; Refund
                          </button>
                        ) : (
                          <div className="trade-action-cell">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy || !canAfford}
                              aria-label={`Accept trade from ${offer.creatorName}: receive ${offer.offerAmount} ${formatGoodName(offer.offerGood)} for ${offer.requestAmount} ${formatGoodName(offer.requestGood)}`}
                              onClick={() => void onAcceptTrade(offer.id)}
                            >
                              Accept Trade
                            </button>
                            {!canAfford && (
                              <span className="trade-reason">
                                Need {offer.requestAmount} {formatGoodName(offer.requestGood)} (have{' '}
                                {haveRequestQty})
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pastOffers.length > 0 && (
          <details style={{ marginTop: '0.9rem' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
              Recent Settled &amp; Cancelled Offers ({pastOffers.length})
            </summary>
            <div className="data-table-wrap" style={{ marginTop: '0.5rem' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Trader</th>
                    <th scope="col">Deal</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pastOffers.slice(0, 12).map((offer) => (
                    <tr key={offer.id}>
                      <td>{offer.creatorName}</td>
                      <td>
                        {offer.offerAmount} {formatGoodName(offer.offerGood)} &rarr;{' '}
                        {offer.requestAmount} {formatGoodName(offer.requestGood)}
                      </td>
                      <td>
                        <span
                          className={
                            offer.status === 'accepted'
                              ? 'badge badge-ready'
                              : 'badge badge-neutral'
                          }
                        >
                          {offer.status === 'accepted'
                            ? `Accepted${offer.acceptedByName ? ` by ${offer.acceptedByName}` : ''}`
                            : 'Cancelled'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </article>

      {/* Post Trade Offer Form */}
      <article className="card" aria-labelledby="post-trade-heading">
        <h3 id="post-trade-heading" className="card-title">
          Post Trade Offer
        </h3>
        <p style={{ marginTop: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
          Offered goods are held in escrow until a neighbor accepts or you cancel for a full refund.
        </p>

        <form className="trade-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="form-field">
            <label htmlFor="trade-offer-good" className="form-label">
              Offer Good
            </label>
            <select
              id="trade-offer-good"
              className="form-control"
              value={offerGood}
              onChange={(e) => {
                setOfferGood(e.target.value as GoodsId);
                setFormError(null);
              }}
            >
              {ALL_GOODS.map((good) => (
                <option key={good.id} value={good.id}>
                  {good.label} ({goodsInventory[good.id] ?? 0} owned)
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="trade-offer-amount" className="form-label">
              Offer Amount (you have {ownedOfferQty})
            </label>
            <input
              id="trade-offer-amount"
              type="number"
              min={1}
              step={1}
              className="form-control"
              value={offerAmount}
              onChange={(e) => {
                setOfferAmount(Number(e.target.value));
                setFormError(null);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="trade-request-good" className="form-label">
              Request Good
            </label>
            <select
              id="trade-request-good"
              className="form-control"
              value={requestGood}
              onChange={(e) => {
                setRequestGood(e.target.value as GoodsId);
                setFormError(null);
              }}
            >
              {ALL_GOODS.map((good) => (
                <option key={good.id} value={good.id}>
                  {good.label} ({goodsInventory[good.id] ?? 0} owned)
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="trade-request-amount" className="form-label">
              Request Amount
            </label>
            <input
              id="trade-request-amount"
              type="number"
              min={1}
              step={1}
              className="form-control"
              value={requestAmount}
              onChange={(e) => {
                setRequestAmount(Number(e.target.value));
                setFormError(null);
              }}
            />
          </div>

          <div className="trade-preview-row">
            <span>Deal fairness:</span>
            <span className={previewRatio.badgeClass}>{previewRatio.text}</span>
          </div>

          {formError && (
            <div className="banner banner-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Posting…' : 'Post Trade Offer'}
          </button>
        </form>
      </article>
    </section>
  );
}
