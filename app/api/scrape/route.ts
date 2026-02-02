
import { NextResponse } from 'next/server';
import FirecrawlApp from '@mendable/firecrawl-js';
import { z } from 'zod';

// Define the schema using Zod specifically for Firecrawl extract
const schema = z.object({
  images: z.array(z.string()).describe("List of product image URLs found on the page."),
});

export async function POST(req: Request) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const { urls, apiKey, maxImages } = await req.json();

        if (!urls || !Array.isArray(urls) || urls.length === 0) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: 'Invalid URLs provided' })}\n\n`));
          controller.close();
          return;
        }

        if (!apiKey) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: 'API Key is required' })}\n\n`));
          controller.close();
          return;
        }

        const app = new FirecrawlApp({ apiKey });
        const totalUrls = urls.length;

        for (let index = 0; index < urls.length; index++) {
          const url = urls[index];
          const trimmedUrl = url.trim();
          if (!trimmedUrl) continue;

          console.log(`Scraping URL ${index + 1}/${totalUrls}: ${trimmedUrl}`);

          try {
            // Send progress update
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({
              type: 'progress',
              current: index + 1,
              total: totalUrls,
              url: trimmedUrl
            })}\n\n`));

            // Attempt 1: Try straightforward extraction
            const scrapeResult = await app.scrapeUrl(trimmedUrl, {
              formats: ['extract'],
              extract: {
                schema: schema as any,
                prompt: "Return a list of all high quality product image URLs from the page. Include the main product image and gallery images."
              }
            });

            let images: string[] = [];

            // @ts-ignore
            if (scrapeResult.success && scrapeResult.extract && scrapeResult.extract.images) {
              // @ts-ignore
              images = scrapeResult.extract.images;
            }

            // Attempt 2: Fallback to HTML scraping if extraction failed or returned 0 images
            if (images.length === 0) {
              console.log("Extraction returned 0 images, falling back to raw HTML parsing...");
              const htmlResult = await app.scrapeUrl(trimmedUrl, {
                formats: ['html'],
              });

              if (htmlResult.success && htmlResult.html) {
                const cheerio = require('cheerio');
                const $ = cheerio.load(htmlResult.html);

                const selectors = [
                  '.imageGallery__mainImage',
                  '.imageGallery__thumbnail img',
                  '.product-gallery__image',
                  '.product-single__photo',
                  '[data-product-single-media-wrapper] img'
                ];

                selectors.forEach(sel => {
                  $(sel).each((_: any, element: any) => {
                    let src = $(element).attr('src') || $(element).attr('data-src');
                    if (src) images.push(src);
                  });
                });

                if (images.length === 0) {
                  console.log("No images found with specific selectors, trying broad img tag search...");
                  $('img').each((_: any, element: any) => {
                    let src = $(element).attr('src');
                    if (src && !src.startsWith('data:')) {
                      if (src.startsWith('//')) src = 'https:' + src;

                      if (src.includes('ctfassets.net')) {
                        images.push(src);
                      } else if ((src.startsWith('http') || src.startsWith('//')) && !src.includes('icon') && !src.includes('logo')) {
                        images.push(src);
                      }
                    }
                  });
                }

                images = images.map(src => {
                  if (src.startsWith('//')) return 'https:' + src;
                  return src;
                }).filter(src => src && !src.startsWith('data:'));

                images = [...new Set(images)];

                const ctfImages = images.filter(img => img.includes('ctfassets.net'));
                if (ctfImages.length > 0) {
                  images = ctfImages;
                }
              }
            }

            // Apply Max Images Limit
            if (maxImages && typeof maxImages === 'number' && maxImages > 0) {
              images = images.slice(0, maxImages);
            }

            // Send result for this URL
            if (images.length > 0) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({
                type: 'result',
                data: {
                  sourceUrl: trimmedUrl,
                  images: images
                }
              })}\n\n`));
            } else {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({
                type: 'result',
                data: {
                  sourceUrl: trimmedUrl,
                  error: 'No images found',
                  images: []
                }
              })}\n\n`));
            }
          } catch (error: any) {
            console.error(`Error scraping ${trimmedUrl}:`, error);
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({
              type: 'result',
              data: {
                sourceUrl: trimmedUrl,
                error: error.message || 'Failed to scrape',
                images: []
              }
            })}\n\n`));
          }
        }

        // Send completion signal
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'complete' })}\n\n`));
        controller.close();

      } catch (error: any) {
        console.error('Server Error:', error);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: 'Internal Server Error', details: error.message })}\n\n`));
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
