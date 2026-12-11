/* A parish on Google's map, shown only when the visitor asks: nothing is fetched from Google before
   "Show map" is pressed (privacy.html says so). Offered only when the parish recorded its coordinates
   and the site has a Google Maps key; otherwise nothing is drawn and the page's plain "Open in Google
   Maps" link, which is always there, does the job. The site's pages send no referrer to other sites;
   this one frame sends the site's address (never the page's), because Google checks the key against it.
   Main export: GoogleMap. */
import { useEffect, useId, useState } from 'react';
import { loadMapKey } from '../api-data.js';
import { A3Icon } from './a3.jsx';

/* "33.8,35.5" when both are usable numbers; '' when the parish has not recorded its place. */
const point = (latitude, longitude) => {
  const pair = [latitude, longitude].map(n => String(n ?? '').trim());
  return pair.every(n => /^-?\d+(\.\d+)?$/.test(n)) ? pair.join(',') : '';
};

export function GoogleMap({ L, lang, name, latitude, longitude }) {
  const at = point(latitude, longitude),
    id = useId();
  const [key, setKey] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let gone = false;
    if (at) loadMapKey().then(found => gone || setKey(found));
    return () => {
      gone = true;
    };
  }, [at]);
  if (!at || !key) return null;
  const src =
    'https://www.google.com/maps/embed/v1/place?' +
    new URLSearchParams({ key, q: at, zoom: 16, language: lang === 'ar' ? 'ar' : 'en', region: 'LB' });
  return (
    <div className="gmap">
      <div className="acts u-mt-12">
        <button
          type="button"
          className="btn btn-soft"
          aria-expanded={open}
          aria-controls={id}
          aria-describedby={id + '-note'}
          onClick={() => setOpen(!open)}
        >
          <A3Icon name="pin" />
          {open ? L('Hide map', 'أخفِ الخريطة') : L('Show map', 'أظهر الخريطة')}
        </button>
      </div>
      <p className="d" id={id + '-note'}>
        {open
          ? L(
              'If the map does not appear, use “Open in Google Maps” above.',
              'إذا لم تظهر الخريطة، فاستعمل «افتح في خرائط Google» أعلاه.'
            )
          : L(
              'The map comes from Google, which sees your internet address when you open it.',
              'الخريطة من Google، وهي ترى عنوانك على الإنترنت عندما تفتحها.'
            )}
      </p>
      <div id={id}>
        {open ? (
          <iframe
            title={L(`Map: ${name}`, `خريطة: ${name}`)}
            src={src}
            referrerPolicy="strict-origin"
            allowFullScreen
          ></iframe>
        ) : null}
      </div>
    </div>
  );
}
