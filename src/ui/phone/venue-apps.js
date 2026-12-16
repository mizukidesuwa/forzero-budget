// @ts-check
import { VENUE_CATEGORY_META, venueAmount, venueLedgerSummary } from '../../data/map-venues.js';
import { button } from './shell.js';

/** @typedef {import('./shell.js').PhoneApp} PhoneApp */
/** @typedef {import('../../data/map-venues.js').MapVenueSpec} MapVenueSpec */
/** @typedef {import('../../data/map-venues.js').VenueLedger} VenueLedger */

/**
 * @param {() => ({ mapId: string, venues: readonly MapVenueSpec[], ledger: VenueLedger, riderPosition: readonly number[], canNavigate: boolean } | undefined)} read
 * @param {() => boolean} en
 * @returns {PhoneApp}
 */
export function venuesApp(read, en) {
  return {
    id: 'venues',
    title: () => (en() ? 'Places & Tab' : '地点与消费'),
    icon: 'M16 4c-5 0-9 3.8-9 8.8c0 6.2 9 15.2 9 15.2s9-9 9-15.2C25 7.8 21 4 16 4zm0 12a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4z',
    available: () => Boolean(read()?.venues.length),
    badge: () => read()?.ledger.purchases.length ?? 0,
    mount({ root, open }) {
      const data = read();
      if (!data) return;
      const isEn = en();
      const summary = venueLedgerSummary(data.ledger, isEn,data.mapId);

      const tabHeading = document.createElement('small');
      tabHeading.textContent = summary.count
        ? summary.text
        : (isEn ? 'No purchases yet. Pull over to a roadside marker to enter.' : '暂未消费。骑行靠近路边标识停稳即可进入。');
      root.append(tabHeading);

      if (summary.count) {
        const receipt = document.createElement('p');
        receipt.className = 'bubble';
        receipt.textContent = [...data.ledger.purchases]
          .reverse()
          .slice(0, 8)
          .map(p => {
            const vName = isEn ? (p.enVenueName ?? p.venueName) : p.venueName;
            const iName = isEn ? (p.enItemName ?? p.itemName) : p.itemName;
            return `${vName} · ${iName}  ${p.price > 0 ? venueAmount(data.mapId,p.price) : (isEn ? 'Free' : '免费')}`;
          })
          .join('\n');
        root.append(receipt);
      }

      const listHeading = document.createElement('small');
      listHeading.textContent = isEn ? 'Roadside Places (tap to view & navigate)' : '路边可交互地点（点击查看与导航）';
      root.append(listHeading);

      const [rx, , rz] = data.riderPosition;
      const sorted = [...data.venues].sort((a, b) =>
        Math.hypot(a.entry[0] - rx, a.entry[1] - rz) - Math.hypot(b.entry[0] - rx, b.entry[1] - rz)
      );

      for (const item of sorted) {
        const meta = VENUE_CATEGORY_META[item.kind];
        const dist = Math.round(Math.hypot(item.entry[0] - rx, item.entry[1] - rz));
        const label = `[${isEn ? meta.en : meta.zh}] ${isEn ? item.enName : item.name}`;
        const btn = button(label, () => open({ id: 'map', key: 'venue:' + item.id }), 'phone-event');
        btn.dataset.venue = item.id;
        const sub = document.createElement('small');
        sub.textContent = `${isEn ? item.enDistrict : item.district} · ${dist} m`;
        btn.append(sub);
        root.append(btn);
      }
    },
  };
}
