export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');

  const { url } = req.query;
  if (!url) {
    return res.status(400).json({ success: false, error: 'URL is required' });
  }

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept':
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
        'Referer': 'https://www.google.com/'
      },
      redirect: 'follow'
    });

    const html = await response.text();
    const isGlobalUsd = url.includes('global.oliveyoung') || url.includes('global.musinsa');

    // Extract Title
    const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = (ogTitleMatch ? ogTitleMatch[1] : titleTagMatch ? titleTagMatch[1] : '').trim();

    let price = null;

    // 1. Check JSON-LD structured data (supports single object, array, and @graph)
    const ldMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    for (const m of ldMatches) {
      try {
        const data = JSON.parse(m[1].trim());
        const items = Array.isArray(data) ? data : data['@graph'] ? data['@graph'] : [data];
        for (const item of items) {
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          if (offer && offer.price) {
            price = parseFloat(String(offer.price).replace(/,/g, ''));
            break;
          }
        }
        if (price) break;
      } catch (e) {}
    }

    // 2. Check OpenGraph / Product Meta Tags
    if (!price) {
      const metaMatch = html.match(
        /<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([\d.,]+)["']/i
      );
      if (metaMatch) {
        price = parseFloat(metaMatch[1].replace(/,/g, ''));
      }
    }

    // 3. Check embedded JSON keys (Next.js __NEXT_DATA__ / Musinsa / Zigzag / Olive Young)
    if (!price) {
      const jsonPricePatterns = [
        /"salePrice"\s*:\s*([\d.]+)/i,
        /"discountPrice"\s*:\s*([\d.]+)/i,
        /"finalPrice"\s*:\s*([\d.]+)/i,
        /"goodsPrice"\s*:\s*([\d.]+)/i,
        /"price"\s*:\s*["']?([\d.]+)["']?/i
      ];
      for (const pattern of jsonPricePatterns) {
        const match = html.match(pattern);
        if (match && parseFloat(match[1]) > 0) {
          price = parseFloat(match[1]);
          break;
        }
      }
    }

    // 4. Olive Young HTML fallback
    if (!price && url.includes('oliveyoung')) {
      const oyMatch =
        html.match(/id=["']totalPrice["'][^>]*>[^0-9]*([\d.,]+)/i) ||
        html.match(/class=["'][^"']*(?:price-2|tx_num)[^"']*["'][^>]*>[^0-9]*([\d.,]+)/i);
      if (oyMatch) {
        price = parseFloat(oyMatch[1].replace(/,/g, ''));
      }
    }

    // Format USD vs KRW cleanly
    if (price !== null && !isNaN(price)) {
      price = isGlobalUsd ? Number(price.toFixed(2)) : Math.round(price);
    } else {
      price = null;
    }

    return res.status(200).json({
      success: Boolean(price || title),
      price,
      title
    });
  } catch (err) {
    console.error('Scraper Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}
