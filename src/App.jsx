import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import './App.css';

const STORAGE_KEYS = {
  LIKES: 'kala_atelier_liked_ids_v1',
  PLAYLISTS: 'kala_atelier_playlists_v1',
};

const DEFAULT_PLAYLISTS = [
  { id: 'pl-favorites-mix', name: 'Atelier Favorites', songIds: [] },
  { id: 'pl-late-session', name: 'Late Session', songIds: [] },
];

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function readLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [songs, setSongs] = useState([]);
  const [currentSong, setCurrentSong] = useState(null);
  const [playQueue, setPlayQueue] = useState([]);
  const [isPlaying, setIsPlaying] = useState(false);

  // Navigation: 'home' | 'discover' | 'search' | 'library'
  const [activeView, setActiveView] = useState('home');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Player state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffleOn, setShuffleOn] = useState(false);
  const [repeatMode, setRepeatMode] = useState('off'); // 'off' | 'all' | 'one'
  const [eqHeights, setEqHeights] = useState([6, 12, 8, 15, 9, 13]);

  // Library & Playlists state
  const [likedIds, setLikedIds] = useState(() =>
    readLocalJson(STORAGE_KEYS.LIKES, [])
  );
  const [playlists, setPlaylists] = useState(() =>
    readLocalJson(STORAGE_KEYS.PLAYLISTS, DEFAULT_PLAYLISTS)
  );
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(() => {
    const initial = readLocalJson(STORAGE_KEYS.PLAYLISTS, DEFAULT_PLAYLISTS);
    return initial[0]?.id || null;
  });
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  // Async & Audio refs
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const audioRef = useRef(null);

  const showToast = (msg) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(''), 2400);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Fetch existing songs from Supabase
  useEffect(() => {
    let mounted = true;

    async function loadSongs() {
      const { data, error: fetchError } = await supabase
        .from('songs')
        .select('*')
        .order('id', { ascending: true });

      if (!mounted) return;

      if (fetchError) {
        setError(fetchError.message);
      } else {
        const list = data || [];
        setSongs(list);
        setPlayQueue(list);
        if (list.length > 0) {
          setCurrentSong((prev) => prev || list[0]);
        }
      }
      setLoading(false);
    }

    loadSongs();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist likes and playlists locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LIKES, JSON.stringify(likedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [likedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(playlists));
    } catch {
      // Ignore storage quota errors
    }
  }, [playlists]);

  // Sync audio volume whenever volume, mute state, or song changes
  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = isMuted ? 0 : volume;
    audioRef.current.muted = isMuted;
  }, [volume, isMuted, currentSong]);

  // Equalizer animation while playing
  useEffect(() => {
    if (!isPlaying) {
      setEqHeights([5, 6, 5, 7, 5, 6]);
      return;
    }

    const interval = setInterval(() => {
      setEqHeights([
        5 + Math.floor(Math.random() * 17),
        5 + Math.floor(Math.random() * 19),
        5 + Math.floor(Math.random() * 16),
        5 + Math.floor(Math.random() * 20),
        5 + Math.floor(Math.random() * 15),
        5 + Math.floor(Math.random() * 18),
      ]);
    }, 130);

    return () => clearInterval(interval);
  }, [isPlaying]);

  const playTrack = (song, customQueue = null) => {
    if (!song) return;
    const queueToUse =
      customQueue && customQueue.length > 0
        ? customQueue
        : playQueue.length > 0
        ? playQueue
        : songs;
    setPlayQueue(queueToUse);

    if (currentSong?.id === song.id && audioRef.current) {
      if (audioRef.current.paused) {
        audioRef.current.play().catch(() => setIsPlaying(false));
      } else {
        audioRef.current.pause();
      }
      return;
    }

    setCurrentSong(song);
    setIsPlaying(true);
    setCurrentTime(0);
  };

  const togglePlayPause = () => {
    if (!currentSong && songs.length > 0) {
      playTrack(songs[0], songs);
      return;
    }
    const audioEl = audioRef.current;
    if (!audioEl) return;

    if (audioEl.paused) {
      audioEl.play().catch(() => setIsPlaying(false));
    } else {
      audioEl.pause();
    }
  };

  const handleNext = () => {
    const queue = playQueue.length > 0 ? playQueue : songs;
    if (queue.length === 0 || !currentSong) return;

    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }

    if (shuffleOn && queue.length > 1) {
      const candidates = queue.filter((s) => s.id !== currentSong.id);
      const randomSong = candidates[Math.floor(Math.random() * candidates.length)];
      playTrack(randomSong, queue);
      return;
    }

    const idx = queue.findIndex((s) => s.id === currentSong.id);
    const isLast = idx === queue.length - 1;
    if (isLast && repeatMode === 'off') {
      setIsPlaying(false);
      return;
    }
    const nextSong = queue[(idx + 1) % queue.length];
    playTrack(nextSong, queue);
  };

  const handlePrevious = () => {
    const queue = playQueue.length > 0 ? playQueue : songs;
    if (queue.length === 0 || !currentSong) return;

    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }

    const idx = queue.findIndex((s) => s.id === currentSong.id);
    const prevSong = queue[(idx - 1 + queue.length) % queue.length];
    playTrack(prevSong, queue);
  };

  const handleSpinRandomCrate = () => {
    if (songs.length === 0) return;
    const pick = songs[Math.floor(Math.random() * songs.length)];
    playTrack(pick, songs);
    showToast(`Crate pick: ${pick.title}`);
  };

  const cycleRepeatMode = () => {
    setRepeatMode((prev) =>
      prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'
    );
  };

  const handleSeek = (e) => {
    const nextTime = Number(e.target.value);
    setCurrentTime(nextTime);
    if (audioRef.current) {
      audioRef.current.currentTime = nextTime;
    }
  };

  // Likes & Playlists helpers
  const toggleLike = (songId) => {
    setLikedIds((prev) => {
      const exists = prev.includes(songId);
      showToast(exists ? 'Removed from Liked' : 'Saved to Liked');
      return exists ? prev.filter((id) => id !== songId) : [...prev, songId];
    });
  };

  const handleCreatePlaylist = (e) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const created = {
      id: `pl-${Date.now()}`,
      name: trimmed,
      songIds: [],
    };
    setPlaylists((prev) => [...prev, created]);
    setSelectedPlaylistId(created.id);
    setNewPlaylistName('');
    showToast(`Created "${trimmed}"`);
  };

  const handleDeletePlaylist = (playlistId) => {
    setPlaylists((prev) => {
      const remaining = prev.filter((p) => p.id !== playlistId);
      if (selectedPlaylistId === playlistId) {
        setSelectedPlaylistId(remaining[0]?.id || null);
      }
      return remaining;
    });
    showToast('Playlist removed');
  };

  const addSongToPlaylist = (playlistId, songId) => {
    if (!playlistId) return;
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.songIds.includes(songId)) {
          showToast(`Already in "${pl.name}"`);
          return pl;
        }
        showToast(`Added to "${pl.name}"`);
        return { ...pl, songIds: [...pl.songIds, songId] };
      })
    );
  };

  const removeSongFromPlaylist = (playlistId, songId) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, songIds: pl.songIds.filter((id) => id !== songId) }
          : pl
      )
    );
    showToast('Removed from playlist');
  };

  // Derived data
  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(songs.map((s) => s.category?.trim()).filter(Boolean))
    );
    return ['All', ...unique];
  }, [songs]);

  const curatedMixes = useMemo(() => {
    if (songs.length === 0) return [];
    const byCategory = {};
    for (const s of songs) {
      const cat = s.category?.trim() || 'Open Studio';
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(s);
    }

    const mixes = Object.entries(byCategory).map(([cat, list]) => ({
      id: `mix-${cat}`,
      title: `${cat} Session`,
      subtitle: `${list.length} ${list.length === 1 ? 'track' : 'tracks'}`,
      badge: 'Curated Mix',
      tracks: list,
    }));

    mixes.unshift({
      id: 'mix-full-atelier',
      title: 'Full Atelier Reel',
      subtitle: `${songs.length} ${songs.length === 1 ? 'track' : 'tracks'} · Continuous`,
      badge: 'All Access',
      tracks: songs,
    });

    return mixes.slice(0, 6);
  }, [songs]);

  const discoveredSongs = useMemo(() => {
    if (selectedCategory === 'All') return songs;
    return songs.filter(
      (s) => s.category?.trim().toLowerCase() === selectedCategory.toLowerCase()
    );
  }, [songs, selectedCategory]);

  const searchedSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter((s) => {
      return (
        s.title?.toLowerCase().includes(q) ||
        s.artist?.toLowerCase().includes(q) ||
        s.category?.toLowerCase().includes(q)
      );
    });
  }, [songs, searchQuery]);

  const likedSongs = useMemo(
    () => songs.filter((s) => likedIds.includes(s.id)),
    [songs, likedIds]
  );

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null,
    [playlists, selectedPlaylistId]
  );

  const activePlaylistSongs = useMemo(() => {
    if (!activePlaylist) return [];
    return activePlaylist.songIds
      .map((id) => songs.find((s) => s.id === id))
      .filter(Boolean);
  }, [activePlaylist, songs]);

  const featuredSong = currentSong || songs[0] || null;
  const isCurrentPlaying = Boolean(currentSong && isPlaying);

  const renderTrackCard = (song, listContext = songs) => {
    const active = currentSong?.id === song.id;
    const liked = likedIds.includes(song.id);

    return (
      <article
        key={song.id}
        className={`track-card ${active && isPlaying ? 'is-playing-card' : ''}`}
      >
        <div className="cover-frame" onClick={() => playTrack(song, listContext)}>
          {song.cover_url ? (
            <img src={song.cover_url} alt={song.title} />
          ) : (
            <span>{song.title?.[0]?.toUpperCase() || '♪'}</span>
          )}

          <div className="cover-play-overlay">
            {song.category ? (
              <span className="category-tag">{song.category}</span>
            ) : (
              <span className="category-tag">Track</span>
            )}
            <button
              type="button"
              className="floating-play-btn"
              aria-label={active && isPlaying ? `Pause ${song.title}` : `Play ${song.title}`}
              onClick={(e) => {
                e.stopPropagation();
                playTrack(song, listContext);
              }}
            >
              {active && isPlaying ? '❚❚' : '▶'}
            </button>
          </div>
        </div>

        <div className="track-meta-main" onClick={() => playTrack(song, listContext)}>
          <div className="track-title">{song.title}</div>
          <div className="track-artist">{song.artist || 'Unknown Artist'}</div>
        </div>

        <div className="track-card-footer">
          <button
            type="button"
            className={`mini-action-btn ${liked ? 'is-liked' : ''}`}
            onClick={() => toggleLike(song.id)}
          >
            {liked ? '♥ Saved' : '♡ Save'}
          </button>

          {playlists.length > 0 && (
            <select
              className="playlist-select"
              aria-label={`Add ${song.title} to playlist`}
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  addSongToPlaylist(e.target.value, song.id);
                  e.target.value = '';
                }
              }}
            >
              <option value="" disabled>
                + Playlist
              </option>
              {playlists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="atelier-app">
      {/* Top Bar */}
      <header className="atelier-header">
        <div className="brand-lockup" onClick={() => setActiveView('home')}>
          <div className="brand-monogram">K</div>
          <div className="brand-name-group">
            <span className="brand-name">KALA</span>
            <span className="brand-sub">Sound Atelier</span>
          </div>
        </div>

        <nav className="atelier-nav" aria-label="Primary Navigation">
          <button
            type="button"
            className={`nav-tab ${activeView === 'home' ? 'is-active' : ''}`}
            onClick={() => setActiveView('home')}
          >
            Room
          </button>
          <button
            type="button"
            className={`nav-tab ${activeView === 'discover' ? 'is-active' : ''}`}
            onClick={() => setActiveView('discover')}
          >
            Discover
          </button>
          <button
            type="button"
            className={`nav-tab ${activeView === 'search' ? 'is-active' : ''}`}
            onClick={() => setActiveView('search')}
          >
            Search
          </button>
          <button
            type="button"
            className={`nav-tab ${activeView === 'library' ? 'is-active' : ''}`}
            onClick={() => setActiveView('library')}
          >
            Library
            <span className="nav-count">{likedIds.length + playlists.length}</span>
          </button>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="ghost-chip-btn"
            onClick={handleSpinRandomCrate}
            disabled={songs.length === 0}
          >
            <span>🎲</span>
            <span>Random Crate</span>
          </button>
        </div>
      </header>

      {toastMessage && (
        <div className="toast-banner" role="status">
          {toastMessage}
        </div>
      )}

      {/* Main Content */}
      <main className="atelier-main">
        {loading && (
          <div className="empty-box">Tuning the studio & loading tracks...</div>
        )}

        {error && (
          <div className="empty-box">Could not load songs: {error}</div>
        )}

        {/* 1. ROOM / HOME */}
        {!loading && !error && activeView === 'home' && (
          <>
            {featuredSong && (
              <section className="spotlight-grid">
                <div className="spotlight-card">
                  <div>
                    <span className="eyebrow-tag">
                      <span>●</span>
                      <span>{isCurrentPlaying ? 'Now Playing in Room' : 'Featured Tape'}</span>
                    </span>
                    <h1 className="spotlight-title">{featuredSong.title}</h1>
                    <p className="spotlight-artist">
                      {featuredSong.artist || 'Unknown Artist'}
                      {featuredSong.category ? ` · ${featuredSong.category}` : ''}
                    </p>
                  </div>

                  <div className="spotlight-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => playTrack(featuredSong, songs)}
                    >
                      <span>{isCurrentPlaying && currentSong?.id === featuredSong.id ? '❚❚' : '▶'}</span>
                      <span>
                        {isCurrentPlaying && currentSong?.id === featuredSong.id
                          ? 'Pause Track'
                          : 'Listen Now'}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => toggleLike(featuredSong.id)}
                    >
                      {likedIds.includes(featuredSong.id) ? '♥ In Library' : '♡ Save Track'}
                    </button>

                    <span className="section-note">
                      {songs.length} {songs.length === 1 ? 'track' : 'tracks'} available
                    </span>
                  </div>
                </div>

                <div className="turntable-panel">
                  <div
                    className={`record-platter ${
                      isCurrentPlaying && currentSong?.id === featuredSong.id ? 'is-spinning' : ''
                    }`}
                  >
                    <div className="record-center-art">
                      {featuredSong.cover_url ? (
                        <img src={featuredSong.cover_url} alt={featuredSong.title} />
                      ) : (
                        <span>{featuredSong.title?.[0]?.toUpperCase() || 'K'}</span>
                      )}
                    </div>
                  </div>
                  <span className="platter-caption">
                    {featuredSong.category || 'STUDIO ARCHIVE'} · {formatTime(duration)}
                  </span>
                </div>
              </section>
            )}

            {/* Curated Mixes */}
            <section>
              <div className="section-head">
                <h2 className="section-title">Curated Sessions</h2>
                <span className="section-note">Click a session to start its queue</span>
              </div>
              <div className="mix-grid">
                {curatedMixes.map((mix) => (
                  <button
                    key={mix.id}
                    type="button"
                    className="mix-card"
                    onClick={() => {
                      if (mix.tracks.length > 0) {
                        playTrack(mix.tracks[0], mix.tracks);
                        showToast(`Playing ${mix.title}`);
                      }
                    }}
                  >
                    <div>
                      <div className="mix-badge">{mix.badge}</div>
                      <div className="mix-name">{mix.title}</div>
                    </div>
                    <div className="mix-meta">{mix.subtitle}</div>
                  </button>
                ))}
              </div>
            </section>

            {/* Full Catalog */}
            <section>
              <div className="section-head">
                <h2 className="section-title">All Tracks</h2>
                <span className="section-note">Synced from your Supabase catalog</span>
              </div>
              {songs.length === 0 ? (
                <div className="empty-box">No songs in your database yet.</div>
              ) : (
                <div className="catalog-grid">
                  {songs.map((song) => renderTrackCard(song, songs))}
                </div>
              )}
            </section>
          </>
        )}

        {/* 2. DISCOVER */}
        {!loading && !error && activeView === 'discover' && (
          <section>
            <div className="section-head">
              <div>
                <h1 className="section-title" style={{ fontSize: '2rem' }}>
                  Discover by Category
                </h1>
                <p className="track-artist">
                  Filter tracks by sound, genre, or mood
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={handleSpinRandomCrate}
              >
                🎲 Surprise Me
              </button>
            </div>

            <div className="chip-row">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`filter-pill ${selectedCategory === cat ? 'is-selected' : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            {discoveredSongs.length === 0 ? (
              <div className="empty-box">No tracks found in "{selectedCategory}".</div>
            ) : (
              <div className="catalog-grid">
                {discoveredSongs.map((song) => renderTrackCard(song, discoveredSongs))}
              </div>
            )}
          </section>
        )}

        {/* 3. SEARCH */}
        {!loading && !error && activeView === 'search' && (
          <section>
            <div className="section-head">
              <div>
                <h1 className="section-title" style={{ fontSize: '2rem' }}>
                  Search Catalog
                </h1>
                <p className="track-artist">
                  Look up songs by title, artist, or category
                </p>
              </div>
            </div>

            <div className="search-toolbar">
              <input
                type="search"
                className="search-box"
                placeholder="Search title, artist, or category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setSearchQuery('')}
                >
                  Clear
                </button>
              )}
            </div>

            {categories.length > 1 && (
              <div className="chip-row">
                {categories
                  .filter((c) => c !== 'All')
                  .map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`filter-pill ${
                        searchQuery.trim().toLowerCase() === cat.toLowerCase()
                          ? 'is-selected'
                          : ''
                      }`}
                      onClick={() => setSearchQuery(cat)}
                    >
                      #{cat}
                    </button>
                  ))}
              </div>
            )}

            {searchedSongs.length === 0 ? (
              <div className="empty-box">
                No tracks matched "{searchQuery}". Try another keyword.
              </div>
            ) : (
              <div className="catalog-grid">
                {searchedSongs.map((song) => renderTrackCard(song, searchedSongs))}
              </div>
            )}
          </section>
        )}

        {/* 4. LIBRARY & PLAYLISTS */}
        {!loading && !error && activeView === 'library' && (
          <section>
            <div className="section-head">
              <div>
                <h1 className="section-title" style={{ fontSize: '2rem' }}>
                  Personal Library & Playlists
                </h1>
                <p className="track-artist">
                  Organize saved favorites and custom playlists
                </p>
              </div>
            </div>

            <div className="library-grid">
              {/* Left: Playlists Manager */}
              <aside className="playlist-sidebar">
                <h2 className="section-title" style={{ fontSize: '1.15rem', marginBottom: 12 }}>
                  Your Playlists
                </h2>

                <form className="create-playlist-form" onSubmit={handleCreatePlaylist}>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="New playlist name..."
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                  />
                  <button type="submit" className="primary-btn" style={{ padding: '9px 14px' }}>
                    Create
                  </button>
                </form>

                <div className="playlist-list">
                  {playlists.map((pl) => {
                    const isSelected = activePlaylist?.id === pl.id;
                    return (
                      <div
                        key={pl.id}
                        className={`playlist-item-row ${isSelected ? 'is-active' : ''}`}
                        onClick={() => setSelectedPlaylistId(pl.id)}
                      >
                        <div>
                          <div className="playlist-item-title">{pl.name}</div>
                          <div className="playlist-item-count">
                            {pl.songIds.length} {pl.songIds.length === 1 ? 'song' : 'songs'}
                          </div>
                        </div>
                        {playlists.length > 1 && (
                          <button
                            type="button"
                            className="mini-action-btn"
                            aria-label={`Delete ${pl.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeletePlaylist(pl.id);
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </aside>

              {/* Right: Active Playlist + Liked Tracks */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                {activePlaylist && (
                  <div className="library-panel">
                    <div className="library-panel-header">
                      <div>
                        <div className="mix-badge">Playlist</div>
                        <h2 className="section-title">{activePlaylist.name}</h2>
                      </div>
                      {activePlaylistSongs.length > 0 && (
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() =>
                            playTrack(activePlaylistSongs[0], activePlaylistSongs)
                          }
                        >
                          ▶ Play Playlist
                        </button>
                      )}
                    </div>

                    {activePlaylistSongs.length === 0 ? (
                      <div className="empty-box">
                        This playlist is empty. Use "+ Playlist" on any track card to add songs here.
                      </div>
                    ) : (
                      <div className="track-rows">
                        {activePlaylistSongs.map((song, idx) => (
                          <div key={`${song.id}-${idx}`} className="track-row">
                            <div
                              className="track-row-left"
                              onClick={() => playTrack(song, activePlaylistSongs)}
                            >
                              <div className="row-thumb">
                                {song.cover_url ? (
                                  <img
                                    src={song.cover_url}
                                    alt={song.title}
                                    className="row-thumb"
                                  />
                                ) : (
                                  <span>♪</span>
                                )}
                              </div>
                              <div>
                                <div className="track-title">{song.title}</div>
                                <div className="track-artist">
                                  {song.artist || 'Unknown Artist'}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className="mini-action-btn"
                                onClick={() => playTrack(song, activePlaylistSongs)}
                              >
                                Play
                              </button>
                              <button
                                type="button"
                                className="mini-action-btn"
                                onClick={() =>
                                  removeSongFromPlaylist(activePlaylist.id, song.id)
                                }
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="library-panel">
                  <div className="library-panel-header">
                    <div>
                      <div className="mix-badge">Saved Collection</div>
                      <h2 className="section-title">Liked Tracks ({likedSongs.length})</h2>
                    </div>
                    {likedSongs.length > 0 && (
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => playTrack(likedSongs[0], likedSongs)}
                      >
                        ▶ Play Liked
                      </button>
                    )}
                  </div>

                  {likedSongs.length === 0 ? (
                    <div className="empty-box">
                      No liked tracks yet. Click "♡ Save" on any song card to bookmark it.
                    </div>
                  ) : (
                    <div className="catalog-grid">
                      {likedSongs.map((song) => renderTrackCard(song, likedSongs))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Persistent Interactive Atelier Player Dock */}
      <footer className="atelier-dock" aria-label="Audio Player">
        <audio
          ref={audioRef}
          key={currentSong?.id || 'empty-audio'}
          src={currentSong?.audio_url || ''}
          autoPlay={isPlaying}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration || 0);
            e.currentTarget.volume = isMuted ? 0 : volume;
            e.currentTarget.muted = isMuted;
          }}
          onEnded={handleNext}
        />

        <div className="dock-main-grid">
          {/* Left: Track Info & Save */}
          <div className="dock-now">
            {currentSong ? (
              <>
                {currentSong.cover_url ? (
                  <img
                    src={currentSong.cover_url}
                    alt={currentSong.title}
                    className="dock-art"
                  />
                ) : (
                  <div className="dock-art">♪</div>
                )}
                <div className="dock-text">
                  <div className="dock-title">{currentSong.title}</div>
                  <div className="dock-artist">
                    {currentSong.artist || 'Unknown Artist'}
                  </div>
                </div>
                <button
                  type="button"
                  className="dock-btn"
                  aria-label="Toggle favorite"
                  onClick={() => toggleLike(currentSong.id)}
                >
                  {likedIds.includes(currentSong.id) ? '♥' : '♡'}
                </button>
              </>
            ) : (
              <div className="dock-artist">Select a track to begin</div>
            )}
          </div>

          {/* Center: Transport & Seek Bar */}
          <div className="dock-controls-col">
            <div className="transport-row">
              <button
                type="button"
                className={`dock-btn ${shuffleOn ? 'is-on' : ''}`}
                onClick={() => setShuffleOn((s) => !s)}
                title="Shuffle"
              >
                ⇄
              </button>
              <button
                type="button"
                className="dock-btn"
                onClick={handlePrevious}
                title="Previous"
              >
                ⏮
              </button>
              <button
                type="button"
                className="dock-play-btn"
                onClick={togglePlayPause}
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? '❚❚' : '▶'}
              </button>
              <button
                type="button"
                className="dock-btn"
                onClick={handleNext}
                title="Next"
              >
                ⏭
              </button>
              <button
                type="button"
                className={`dock-btn ${repeatMode !== 'off' ? 'is-on' : ''}`}
                onClick={cycleRepeatMode}
                title={`Repeat: ${repeatMode}`}
              >
                {repeatMode === 'one' ? '↻1' : '↻'}
              </button>
            </div>

            <div className="scrubber-row">
              <span className="time-readout">{formatTime(currentTime)}</span>
              <input
                type="range"
                className="range-slider"
                min={0}
                max={duration || 100}
                step={0.1}
                value={Math.min(currentTime, duration || 100)}
                onChange={handleSeek}
                aria-label="Seek timeline"
              />
              <span className="time-readout">{formatTime(duration)}</span>
            </div>
          </div>

          {/* Right: Volume & Equalizer Bars */}
          <div className="dock-side-right">
            <div className="volume-group">
              <button
                type="button"
                className="dock-btn"
                style={{ padding: 0 }}
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? '🔇' : '🔊'}
              </button>
              <input
                type="range"
                className="range-slider"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  setIsMuted(false);
                  setVolume(Number(e.target.value));
                }}
                aria-label="Volume"
              />
            </div>

            <div className="spectrum-strip" aria-hidden="true">
              {eqHeights.map((h, idx) => (
                <span
                  key={idx}
                  className="spec-bar"
                  style={{ height: `${h}px` }}
                />
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}