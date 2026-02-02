'use client';

import React, { useState } from 'react';
import { Loader2, Download, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';

interface ScrapeResult {
  sourceUrl: string;
  images?: string[];
  error?: string;
}

export default function Home() {
  const [urls, setUrls] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [maxImages, setMaxImages] = useState('10');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<ScrapeResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedImages, setSelectedImages] = useState<Set<string>>(new Set());
  const [expandedResults, setExpandedResults] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<{ current: number; total: number; url: string } | null>(null);

  // Helper to create unique key for each image (sourceUrl + imageUrl)
  const getImageKey = (sourceUrl: string, imageUrl: string) => `${sourceUrl}|||${imageUrl}`;
  const parseImageKey = (key: string) => {
    const [sourceUrl, imageUrl] = key.split('|||');
    return { sourceUrl, imageUrl };
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      // Parse CSV - handle both comma and newline separated values
      // Also handle headers by filtering out common header terms
      const lines = text.split(/[\r\n]+/).filter(line => line.trim());
      const urlPattern = /https?:\/\/[^\s,]+/gi;
      const extractedUrls: string[] = [];

      lines.forEach(line => {
        // Skip likely header rows
        if (line.toLowerCase().includes('url') && line.length < 50) return;

        // Extract URLs from the line (handles CSV with multiple columns)
        const matches = line.match(urlPattern);
        if (matches) {
          extractedUrls.push(...matches);
        }
      });

      if (extractedUrls.length > 0) {
        setUrls(extractedUrls.join('\n'));
        setError(null);
      } else {
        setError('No valid URLs found in the CSV file');
      }
    };

    reader.onerror = () => {
      setError('Failed to read the CSV file');
    };

    reader.readAsText(file);
    // Reset the input so the same file can be uploaded again
    e.target.value = '';
  };

  const handleScrape = async () => {
    if (!apiKey) {
      setError('Please provide a Firecrawl API Key');
      return;
    }

    setLoading(true);
    setError(null);
    setResults([]);
    setSelectedImages(new Set());
    setExpandedResults(new Set());
    setProgress(null);

    try {
      const urlList = urls.split('\n').filter(u => u.trim());
      const maxImagesNum = parseInt(maxImages) || undefined;

      const response = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: urlList, apiKey, maxImages: maxImagesNum }),
      });

      if (!response.ok || !response.body) {
        throw new Error('Failed to start scraping');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = JSON.parse(line.slice(6));

            if (data.error) {
              setError(data.error);
              setLoading(false);
              return;
            }

            if (data.type === 'progress') {
              setProgress({ current: data.current, total: data.total, url: data.url });
            } else if (data.type === 'result') {
              setResults(prev => [...prev, data.data]);
            } else if (data.type === 'complete') {
              setProgress(null);
              setLoading(false);
            }
          }
        }
      }
    } catch (e: any) {
      setError(e.message || 'An unexpected error occurred.');
      setLoading(false);
      setProgress(null);
    }
  };

  const toggleImageSelection = (sourceUrl: string, imgUrl: string) => {
    const key = getImageKey(sourceUrl, imgUrl);
    const next = new Set(selectedImages);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    setSelectedImages(next);
  };

  const toggleResultExpanded = (idx: number) => {
    const next = new Set(expandedResults);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setExpandedResults(next);
  };

  const selectAllImages = () => {
    const allImageKeys = results.flatMap(r =>
      (r.images || []).map(img => getImageKey(r.sourceUrl, img))
    );
    setSelectedImages(new Set(allImageKeys));
  };

  const deselectAllImages = () => {
    setSelectedImages(new Set());
  };

  const getSelectedData = () => {
    // Group selected images back by source URL
    const selectedBySource: { [sourceUrl: string]: string[] } = {};

    selectedImages.forEach(key => {
      const { sourceUrl, imageUrl } = parseImageKey(key);
      if (!selectedBySource[sourceUrl]) {
        selectedBySource[sourceUrl] = [];
      }
      selectedBySource[sourceUrl].push(imageUrl);
    });

    return Object.entries(selectedBySource).map(([sourceUrl, images]) => ({
      sourceUrl,
      images
    }));
  };

  const downloadCSV = () => {
    const dataToExport = getSelectedData();
    if (dataToExport.length === 0) {
      alert("No images selected");
      return;
    }

    const headers = ['Source URL', 'Image URL'];
    const rows = dataToExport.flatMap(r =>
      (r.images || []).map(img => [r.sourceUrl, img])
    );

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(c => `"${c.replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'pdp_images.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const totalImages = results.reduce((sum, r) => sum + (r.images?.length || 0), 0);

  return (
    <div className="flex bg-white min-h-screen text-[#071D49]" style={{ fontFamily: "'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      {/* Sidebar - Configuration */}
      <aside className="w-96 bg-white border-r border-gray-200 flex flex-col shadow-xl z-10 h-screen sticky top-0 overflow-y-auto">
        <div className="p-6 border-b border-gray-100 bg-gradient-to-r from-gray-50 to-white">
          <h1 className="text-xl font-bold tracking-tight text-gray-900 flex items-center gap-2">
            <span className="text-blue-600">⚡</span> PDP Scraper
          </h1>
          <p className="text-xs text-gray-500 mt-1">Extract product images effortlessly.</p>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* API Key Section */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#071D49] uppercase tracking-wider">Firecrawl API Key</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="fc-..."
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-mono"
            />
            <p className="text-[10px] text-gray-400">Your API key is processed securely on the server.</p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#071D49] uppercase tracking-wider flex justify-between">
              <span>Target URLs</span>
              <span className="text-gray-400 font-normal normal-case">One per line</span>
            </label>
            <textarea
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              placeholder="https://example.com/product/1..."
              className="w-full h-48 px-3 py-2 bg-white border border-[#9CA5B6]/30 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#071D49]/20 focus:border-[#071D49] transition-all resize-y"
              spellCheck={false}
            />
            <div className="flex items-center gap-2">
              <label className="flex-1 cursor-pointer">
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="px-3 py-2 bg-white border border-[#9CA5B6]/30 rounded-full text-xs text-[#071D49] hover:bg-[#9CA5B6]/10 hover:border-[#071D49] transition-colors text-center font-medium">
                  📄 Upload CSV
                </div>
              </label>
              {urls && (
                <button
                  onClick={() => setUrls('')}
                  className="px-3 py-2 bg-white border border-[#9CA5B6]/30 rounded-full text-xs text-[#071D49] hover:bg-red-50 hover:border-red-200 hover:text-red-600 transition-colors font-medium"
                  title="Clear URLs"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="text-[10px] text-[#9CA5B6]">Upload a CSV file with URLs or paste them directly above</p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#071D49] uppercase tracking-wider">Max Images per URL</label>
            <input
              type="number"
              value={maxImages}
              onChange={(e) => setMaxImages(e.target.value)}
              placeholder="10"
              min="1"
              max="50"
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            <p className="text-[10px] text-gray-400">Limit the number of images returned per URL (1-50)</p>
          </div>

          <button
            onClick={handleScrape}
            disabled={loading || !urls || !apiKey}
            className={`
                w-full py-3 px-4 rounded-lg font-medium text-sm flex items-center justify-center gap-2 transition-all shadow-sm
                ${loading || !urls || !apiKey
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                : 'bg-gray-900 text-white hover:bg-black hover:shadow-md active:scale-[0.98]'}
            `}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Start Scraping'}
          </button>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-xs">
              {error}
            </div>
          )}

          {progress && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-[#071D49]">
                <span>Scraping progress</span>
                <span className="font-medium">{progress.current} / {progress.total}</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-blue-500 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${(progress.current / progress.total) * 100}%` }}
                />
              </div>
              <p className="text-[10px] text-[#9CA5B6] truncate">
                Currently scraping: {progress.url}
              </p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#9CA5B6]/20 text-[10px] text-center text-[#9CA5B6]">
          Powered by Firecrawl
        </div>
      </aside>

      {/* Main Content - Results */}
      <main className="flex-1 p-8 overflow-y-auto">
        <header className="flex justify-between items-center mb-8">
          <h2 className="text-2xl font-bold text-[#071D49]">
            Results
            {results.length > 0 && <span className="ml-3 px-2 py-1 bg-[#071D49]/10 text-[#071D49] text-sm font-medium rounded-full align-middle">{results.length} URLs</span>}
          </h2>

          <div className="flex gap-3">
            {results.length > 0 && (
              <button
                onClick={selectedImages.size === totalImages ? deselectAllImages : selectAllImages}
                disabled={totalImages === 0}
                className="px-4 py-2 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 hover:border-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2 shadow-sm"
              >
                {selectedImages.size === totalImages ? 'Deselect All' : 'Select All'}
              </button>
            )}
            <button
              onClick={downloadCSV}
              disabled={selectedImages.size === 0}
              className="px-4 py-2 bg-[#071D49] text-white rounded-full text-sm font-medium hover:bg-[#071D49]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2 shadow-sm"
            >
              <Download size={16} />
              Download CSV ({selectedImages.size})
            </button>
          </div>
        </header>

        {results.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-[60vh] border-2 border-dashed border-gray-200 rounded-2xl bg-white/50">
            <div className="p-4 bg-gray-50 rounded-full mb-4">
              <span className="text-2xl">🖼️</span>
            </div>
            <h3 className="text-lg font-medium text-gray-900">No images scraped yet</h3>
            <p className="text-gray-500 text-sm mt-1 max-w-sm text-center">
              Enter your target URLs and API key in the sidebar to start extracting product images.
            </p>
          </div>
        ) : (
          <div className="space-y-4 pb-20">
            {results.map((result, idx) => {
              const isExpanded = expandedResults.has(idx);
              return (
                <article key={idx} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden transition-shadow duration-300">
                  <div
                    className="px-6 py-4 flex items-center justify-between cursor-pointer hover:bg-gray-50 transition-colors"
                    onClick={() => toggleResultExpanded(idx)}
                  >
                    <div className="flex items-center gap-3 overflow-hidden flex-1">
                      <span className="flex-shrink-0 w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs font-bold">
                        {idx + 1}
                      </span>
                      <a
                        href={result.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-gray-600 hover:text-blue-600 hover:underline truncate font-medium transition-colors"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {result.sourceUrl}
                      </a>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-full text-gray-600">
                        {result.images?.length || 0} Images
                      </span>
                      {isExpanded ? <ChevronUp size={20} className="text-gray-400" /> : <ChevronDown size={20} className="text-gray-400" />}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-6 border-t border-gray-100">
                      {result.error ? (
                        <div className="p-4 bg-red-50 text-red-600 text-xs rounded-lg border border-red-100 flex items-center gap-2">
                          <span className="font-bold">Error:</span> {result.error}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                          {result.images?.map((img, i) => {
                            const imageKey = getImageKey(result.sourceUrl, img);
                            const isSelected = selectedImages.has(imageKey);
                            return (
                              <div
                                key={i}
                                onClick={() => toggleImageSelection(result.sourceUrl, img)}
                                className={`group relative aspect-square bg-white rounded-lg border overflow-hidden transition-all cursor-pointer ${isSelected ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-gray-100 hover:border-blue-200'}`}
                              >
                                <img
                                  src={img}
                                  alt={`Product ${i + 1}`}
                                  className={`w-full h-full object-contain p-4 transition-transform duration-500 ease-out ${isSelected ? 'scale-90' : 'group-hover:scale-110'}`}
                                  loading="lazy"
                                />

                                {/* Selection Indicator */}
                                <div className={`absolute top-2 right-2 z-10 transition-all ${isSelected ? 'opacity-100 scale-100' : 'opacity-0 scale-75 group-hover:opacity-100'}`}>
                                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shadow-sm border ${isSelected ? 'bg-blue-500 border-blue-500 text-white' : 'bg-white border-gray-300'}`}>
                                    {isSelected && <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                                  </div>
                                </div>

                                {/* Hover Actions */}
                                <div className="absolute inset-x-0 bottom-0 p-2 opacity-0 group-hover:opacity-100 transition-opacity flex justify-center pb-4">
                                  <a
                                    href={img}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="p-1.5 bg-white text-gray-600 rounded-full shadow-md hover:text-blue-600 hover:scale-110 active:scale-95 transition-all"
                                    title="View Full Size"
                                  >
                                    <ExternalLink size={14} />
                                  </a>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
