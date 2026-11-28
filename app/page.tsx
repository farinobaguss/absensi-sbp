// @ts-nocheck
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import * as XLSX from 'xlsx';
import {
  Clock, MapPin, Camera, CheckCircle2, History, User,
  LayoutDashboard, Users, Building2, Calendar, FileSpreadsheet,
  LogIn, LogOut, Menu, X, ScanFace, Plus, Download, RefreshCw, AlertCircle, Lock, Trash2
} from 'lucide-react';

function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export default function AbsensiApp() {
  // Navigasi & Mode
  const [viewMode, setViewMode] = useState('employee');
  const [empTab, setEmpTab] = useState('absen');
  const [hrdTab, setHrdTab] = useState('ringkasan');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Kunci Akses Panel HRD
const [hrdUnlocked, setHrdUnlocked] = useState(false);
const [pinModalOpen, setPinModalOpen] = useState(false);
const [pinInput, setPinInput] = useState('');
const [pinError, setPinError] = useState('');
const HRD_PIN = process.env.NEXT_PUBLIC_HRD_PIN || '123456';

const handleToggleMode = () => {
  if (viewMode === 'employee') {
    if (hrdUnlocked) {
      setViewMode('hrd');
    } else {
      setPinInput('');
      setPinError('');
      setPinModalOpen(true);
    }
  } else {
    setHrdUnlocked(false);
    setViewMode('employee');
  }
};

const handleVerifyPin = (e) => {
  e.preventDefault();
  if (pinInput === HRD_PIN) {
    setHrdUnlocked(true);
    setPinModalOpen(false);
    setPinInput('');
    setPinError('');
    setViewMode('hrd');
  } else {
    setPinError('PIN salah! Silakan coba lagi.');
  }
};

  // Waktu & AI Model (diisi via useEffect agar lolos prerender Next.js 16)
  const [now, setNow] = useState(null);
  const [todayStr, setTodayStr] = useState('');
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const faceApiRef = useRef(null);

  // Data dari Supabase
  const [profiles, setProfiles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [attendances, setAttendances] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [loadingData, setLoadingData] = useState(true);

  // GPS
  const [userCoords, setUserCoords] = useState(null);
  const [gpsError, setGpsError] = useState('');

  // Kamera & Liveness Modal
  const [cameraModal, setCameraModal] = useState({ open: false, mode: null, targetUser: null });
  const [livenessStep, setLivenessStep] = useState(0);
  const [cameraMsg, setCameraMsg] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);

  // Form Input HRD
  const [newEmp, setNewEmp] = useState({ nama: '', email: '', role: 'karyawan', cabang_id: '' });
  const [newBranch, setNewBranch] = useState({ nama: '', alamat: '', latitude: '', longitude: '', radius_meter: 200 });
  const [newShift, setNewShift] = useState({ kode: '', nama: '', jam_masuk: '08:00', jam_pulang: '17:00' });
  const [selectedDate, setSelectedDate] = useState('');

  // 1. Jam Real-time & Tanggal Lokal
  useEffect(() => {
    const updateClock = () => {
      const current = new Date();
      setNow(current);
      const localDate = current.toLocaleDateString('en-CA');
      setTodayStr(localDate);
      setSelectedDate((prev) => prev || localDate);
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  // 2. Load Model AI Face-API
  useEffect(() => {
    async function loadModels() {
      try {
        const faceapi = await import('@vladmandic/face-api');
        faceApiRef.current = faceapi;

        // Inisialisasi backend TensorFlow sebelum memuat model
        try {
          await faceapi.tf.setBackend('webgl');
        } catch {
          await faceapi.tf.setBackend('cpu');
        }
        await faceapi.tf.ready();

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
          faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
          faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
        ]);
        setModelsLoaded(true);
      } catch (err) {
        console.error('Gagal memuat model AI:', err);
      }
    }
    loadModels();
  }, []);

  // 3. Ambil Data Database & Lokasi GPS
  const fetchAllData = async () => {
    setLoadingData(true);
    const [pRes, bRes, sRes, schRes, aRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: true }),
      supabase.from('branches').select('*').order('created_at', { ascending: true }),
      supabase.from('shifts').select('*').order('created_at', { ascending: true }),
      supabase.from('schedules').select('*'),
      supabase.from('attendances').select('*').order('created_at', { ascending: false }),
    ]);

    if (pRes.data) {
      setProfiles(pRes.data);
      if (!currentUser && pRes.data.length > 0) setCurrentUser(pRes.data[0]);
      else if (currentUser) {
        const updated = pRes.data.find((u) => u.id === currentUser.id);
        if (updated) setCurrentUser(updated);
      }
    }
    if (bRes.data) {
      setBranches(bRes.data);
      if (!newEmp.cabang_id && bRes.data.length > 0) {
        setNewEmp((prev) => ({ ...prev, cabang_id: bRes.data[0].id }));
      }
    }
    if (sRes.data) setShifts(sRes.data);
    if (schRes.data) setSchedules(schRes.data);
    if (aRes.data) setAttendances(aRes.data);
    setLoadingData(false);
  };

  const refreshLocation = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser tidak mendukung GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsError('');
      },
      () => setGpsError('Izin lokasi ditolak atau GPS tidak aktif.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  useEffect(() => {
    fetchAllData();
    refreshLocation();
  }, []);

  // Data Karyawan Aktif Hari Ini
  const userBranch = branches.find((b) => b.id === currentUser?.cabang_id) || branches[0];
  const todaySchedule = schedules.find((s) => s.user_id === currentUser?.id && s.tanggal === todayStr);
  const activeShift = shifts.find((s) => s.id === todaySchedule?.shift_id) || shifts[0];
  const todayAttendance = attendances.find((a) => a.user_id === currentUser?.id && a.tanggal === todayStr);

  const distanceToBranch =
    userCoords && userBranch
      ? getDistanceMeters(userCoords.lat, userCoords.lng, userBranch.latitude, userBranch.longitude)
      : null;
  const isWithinRadius =
    distanceToBranch !== null && userBranch ? distanceToBranch <= userBranch.radius_meter : false;

  // Kontrol Kamera & Liveness Detection
  const closeCamera = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraModal({ open: false, mode: null, targetUser: null });
    setLivenessStep(0);
  };

  const openCamera = async (mode, targetUser = currentUser) => {
    if (!modelsLoaded) {
      alert('Model AI wajah sedang dimuat, tunggu beberapa detik lalu coba lagi.');
      return;
    }
    if (mode !== 'enroll' && !targetUser?.face_descriptor) {
      alert('Wajah belum terdaftar! Silakan daftarkan wajah terlebih dahulu di Panel HRD > Karyawan.');
      return;
    }

    setCameraModal({ open: true, mode, targetUser });
    setLivenessStep(1);
    setCameraMsg('Posisikan wajah di dalam lingkaran');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 480, height: 480 },
      });
      streamRef.current = stream;
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          startFaceDetectionLoop(mode, targetUser);
        }
      }, 300);
    } catch (err) {
      setCameraMsg('Gagal mengakses kamera. Pastikan izin kamera diizinkan.');
    }
  };

  const startFaceDetectionLoop = (mode, targetUser) => {
    const faceapi = faceApiRef.current;
    let step = 1;
    let firstTurnSide = null;

    intervalRef.current = setInterval(async () => {
      if (!videoRef.current || videoRef.current.readyState !== 4) return;

      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setCameraMsg('Wajah tidak terdeteksi, hadapkan wajah ke kamera');
        return;
      }

      if (mode === 'enroll') {
        clearInterval(intervalRef.current);
        setCameraMsg('Menyimpan data biometrik wajah...');
        const descriptorArray = Array.from(detection.descriptor);
        await supabase.from('profiles').update({ face_descriptor: descriptorArray }).eq('id', targetUser.id);
        await fetchAllData();
        closeCamera();
        alert(`Wajah ${targetUser.nama} berhasil didaftarkan!`);
        return;
      }

      const jaw = detection.landmarks.getJawOutline();
      const nose = detection.landmarks.getNose()[3];
      const leftEdge = jaw[0].x;
      const rightEdge = jaw[16].x;
      const ratio = (nose.x - leftEdge) / (rightEdge - leftEdge);

      if (step === 1) {
        if (ratio > 0.38 && ratio < 0.62) {
          step = 2;
          setLivenessStep(2);
          setCameraMsg('Bagus! Sekarang toleh pelan ke KIRI');
        }
      } else if (step === 2) {
        if (ratio < 0.35 || ratio > 0.65) {
          firstTurnSide = ratio < 0.35 ? 'low' : 'high';
          step = 3;
          setLivenessStep(3);
          setCameraMsg('Lanjut! Sekarang toleh pelan ke KANAN');
        }
      } else if (step === 3) {
        const turnedOpposite =
          (firstTurnSide === 'low' && ratio > 0.63) ||
          (firstTurnSide === 'high' && ratio < 0.37);
        if (turnedOpposite) {
          step = 4;
          setLivenessStep(4);
          setCameraMsg('Kembali menghadap lurus ke kamera...');
        }
      } else if (step === 4) {
     if (ratio > 0.42 && ratio < 0.58) {
       clearInterval(intervalRef.current);
       setCameraMsg('Tahan posisi lurus, mencocokkan wajah...');

       // Jeda 500ms agar kepala benar-benar diam dan tidak buram
       setTimeout(async () => {
         if (!videoRef.current) return;
         const finalDetection = await faceapi
           .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
           .withFaceLandmarks()
           .withFaceDescriptor();

         if (!finalDetection) {
           closeCamera();
           alert('Wajah tidak terdeteksi saat verifikasi akhir. Silakan coba lagi.');
           return;
         }

         const savedDescriptor = new Float32Array(targetUser.face_descriptor);
         const distance = faceapi.euclideanDistance(finalDetection.descriptor, savedDescriptor);

         // Toleransi 0.60 agar akurat lintas kamera laptop/HP & beda cahaya
         if (distance > 0.60) {
           closeCamera();
           alert(`Wajah tidak cocok! (Skor jarak: ${distance.toFixed(2)}, batas maks: 0.60).`);
           return;
         }

         const canvas = document.createElement('canvas');
         canvas.width = videoRef.current.videoWidth;
         canvas.height = videoRef.current.videoHeight;
         canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
         const photoDataUrl = canvas.toDataURL('image/jpeg', 0.6);

         await processAttendance(mode, photoDataUrl);
         closeCamera();
       }, 500);
     }
   }
  }, 250);
};

  const processAttendance = async (mode, photoUrl) => {
    const currentTime = new Date();
    if (mode === 'clock_in') {
      let statusMasuk = 'Tepat Waktu';
      let menitTerlambat = 0;

      if (activeShift?.jam_masuk) {
        const [hh, mm] = activeShift.jam_masuk.split(':').map(Number);
        const shiftStart = new Date();
        shiftStart.setHours(hh, mm, 0, 0);
        if (currentTime > shiftStart) {
          statusMasuk = 'Terlambat';
          menitTerlambat = Math.floor((currentTime - shiftStart) / 60000);
        }
      }

      await supabase.from('attendances').insert({
        user_id: currentUser.id,
        tanggal: todayStr,
        clock_in: currentTime.toISOString(),
        status_masuk: statusMasuk,
        menit_terlambat: menitTerlambat,
        lat_in: userCoords?.lat || null,
        lng_in: userCoords?.lng || null,
        foto_in_url: photoUrl,
      });
    } else if (mode === 'clock_out' && todayAttendance) {
      await supabase
        .from('attendances')
        .update({ clock_out: currentTime.toISOString() })
        .eq('id', todayAttendance.id);
    }
    await fetchAllData();
  };

 // Fungsi Panel HRD
  const handleAddEmployee = async (e) => {
    e.preventDefault();
    if (!newEmp.nama || !newEmp.email) return;
    const { error } = await supabase.from('profiles').insert({
      ...newEmp,
      cabang_id: newEmp.cabang_id || branches[0]?.id || null,
    });
    if (error) {
      alert('Gagal menambah karyawan: ' + error.message);
      return;
    }
    setNewEmp({ nama: '', email: '', role: 'karyawan', cabang_id: branches[0]?.id || '' });
    fetchAllData();
  };

  const handleDeleteEmployee = async (emp) => {
    const yakin = confirm(`Hapus karyawan "${emp.nama}" beserta seluruh riwayat absensinya?`);
    if (!yakin) return;

    // Hapus data relasi terlebih dahulu agar tidak terkena error foreign key
    await supabase.from('attendances').delete().eq('profile_id', emp.id);
    await supabase.from('attendances').delete().eq('user_id', emp.id);
    await supabase.from('schedules').delete().eq('profile_id', emp.id);
    await supabase.from('schedules').delete().eq('user_id', emp.id);

    const { error } = await supabase.from('profiles').delete().eq('id', emp.id);
    if (error) {
      alert('Gagal menghapus karyawan: ' + error.message);
      return;
    }

    await fetchAllData();
  };

  const handleAddBranch = async (e) => {
    e.preventDefault();
    if (!newBranch.nama || !newBranch.latitude || !newBranch.longitude) return;
    const { error } = await supabase.from('branches').insert({
      ...newBranch,
      latitude: parseFloat(newBranch.latitude),
      longitude: parseFloat(newBranch.longitude),
      radius_meter: parseInt(newBranch.radius_meter, 10),
    });
    if (error) {
      alert('Gagal menyimpan cabang: ' + error.message);
      return;
    }
    setNewBranch({ nama: '', alamat: '', latitude: '', longitude: '', radius_meter: 200 });
    fetchAllData();
  };

  const handleAddShift = async (e) => {
    e.preventDefault();
    if (!newShift.kode || !newShift.nama) return;
    await supabase.from('shifts').insert(newShift);
    setNewShift({ kode: '', nama: '', jam_masuk: '08:00', jam_pulang: '17:00' });
    fetchAllData();
  };

  const handleAssignSchedule = async (userId, shiftId) => {
    await supabase.from('schedules').upsert(
      { user_id: userId, tanggal: selectedDate, shift_id: shiftId || null },
      { onConflict: 'user_id,tanggal' }
    );
    fetchAllData();
  };

  const exportExcel = (rows, filename) => {
    const formatted = rows.map((a) => {
      const emp = profiles.find((p) => p.id === a.user_id);
      return {
        Tanggal: a.tanggal,
        Nama_Karyawan: emp?.nama || '-',
        Email: emp?.email || '-',
        Jam_Masuk: a.clock_in ? new Date(a.clock_in).toLocaleTimeString('id-ID') : '-',
        Jam_Pulang: a.clock_out ? new Date(a.clock_out).toLocaleTimeString('id-ID') : '-',
        Status: a.status_masuk || '-',
        Terlambat_Menit: a.menit_terlambat || 0,
      };
    });
    const ws = XLSX.utils.json_to_sheet(formatted);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Absensi');
    XLSX.writeFile(wb, filename);
  };

  const formatTime = (iso) =>
    iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '--:--';

  if (loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 font-medium">
        Memuat sistem Absensi SBP...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 flex justify-center">
      <div className={`w-full ${viewMode === 'employee' ? 'max-w-md' : 'max-w-5xl'} bg-white min-h-screen shadow-lg flex flex-col relative`}>
        
    {/* HEADER */}
    <header className="bg-blue-700 text-white px-4 py-3.5 flex items-center justify-between sticky top-0 z-30 shadow">
    <div className="flex items-center gap-2.5">
    {viewMode === 'hrd' && (
      <button
        onClick={() => setDrawerOpen(true)}
        className="md:hidden p-1.5 rounded-lg bg-blue-800 hover:bg-blue-600"
      >
        <Menu className="w-5 h-5" />
      </button>
    )}
    <div>
      <h1 className="font-bold text-base tracking-tight">ABSENSI SBP</h1>
      <p className="text-[11px] text-blue-100">
        {viewMode === 'employee' ? 'Sistem Absensi Biometrik & GPS' : 'Panel Manajemen HRD'}
      </p>
    </div>
  </div>

  <button
    onClick={handleToggleMode}
    className="text-xs font-semibold bg-white text-blue-700 px-3 py-1.5 rounded-full shadow-sm hover:bg-blue-50 flex items-center gap-1.5"
  >
    {viewMode === 'employee' && <Lock className="w-3.5 h-3.5" />}
    {viewMode === 'employee' ? 'Panel HRD' : 'Mode Absen'}
  </button>
</header>

        {/* ================= MODE KARYAWAN ================= */}
        {viewMode === 'employee' && (
          <main className="flex-1 p-4 pb-24 space-y-4 overflow-y-auto">
            {empTab === 'absen' && (
              <>
                <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-md">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-blue-100">
                        {now
                          ? now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
                          : 'Memuat tanggal...'}
                      </p>
                      <p className="text-3xl font-extrabold tracking-wider mt-1 font-mono">
                        {now ? now.toLocaleTimeString('id-ID', { hour12: false }) : '--:--:--'}
                      </p>
                    </div>
                    <span className="text-xs bg-white/20 px-2.5 py-1 rounded-full font-medium">
                      {activeShift ? `${activeShift.nama} (${activeShift.jam_masuk.slice(0, 5)} - ${activeShift.jam_pulang.slice(0, 5)})` : 'Shift Umum'}
                    </span>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/20 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-amber-300 shrink-0" />
                      {gpsError ? (
                        <span className="text-amber-200">{gpsError}</span>
                      ) : distanceToBranch !== null ? (
                        <span>
                          Jarak ke <b>{userBranch?.nama}</b>: <b>{distanceToBranch}m</b> (Maks {userBranch?.radius_meter}m)
                        </span>
                      ) : (
                        <span>Mendeteksi lokasi GPS...</span>
                      )}
                    </div>
                    <button onClick={refreshLocation} className="p-1 bg-white/15 rounded-full hover:bg-white/25" title="Perbarui GPS">
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="border rounded-xl p-3.5 bg-slate-50">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                      <LogIn className="w-4 h-4 text-emerald-600" /> Jam Masuk
                    </div>
                    <p className="text-xl font-bold mt-1">{formatTime(todayAttendance?.clock_in)}</p>
                    {todayAttendance?.status_masuk && (
                      <span
                        className={`inline-block mt-1 text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          todayAttendance.status_masuk === 'Tepat Waktu'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {todayAttendance.status_masuk}
                        {todayAttendance.menit_terlambat > 0 ? ` (${todayAttendance.menit_terlambat}m)` : ''}
                      </span>
                    )}
                  </div>

                  <div className="border rounded-xl p-3.5 bg-slate-50">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                      <LogOut className="w-4 h-4 text-rose-600" /> Jam Pulang
                    </div>
                    <p className="text-xl font-bold mt-1">{formatTime(todayAttendance?.clock_out)}</p>
                    <span className="inline-block mt-1 text-[10px] text-slate-400">
                      {todayAttendance?.clock_out ? 'Selesai bekerja' : 'Belum absen pulang'}
                    </span>
                  </div>
                </div>

                {!currentUser?.face_descriptor && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-xl text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      Wajah Anda belum terdaftar. Masuk ke <b>Panel HRD &gt; Karyawan</b> lalu klik tombol <b>Daftarkan Wajah</b>.
                    </div>
                  </div>
                )}

                {!isWithinRadius && distanceToBranch !== null && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      Anda berada di luar radius kantor ({distanceToBranch}m). Pastikan koordinat cabang sesuai lokasi Anda.
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    disabled={!!todayAttendance?.clock_in || !isWithinRadius}
                    onClick={() => openCamera('clock_in')}
                    className="py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 bg-emerald-600 text-white shadow hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Camera className="w-4 h-4" /> Clock In
                  </button>

                  <button
                    disabled={!todayAttendance?.clock_in || !!todayAttendance?.clock_out || !isWithinRadius}
                    onClick={() => openCamera('clock_out')}
                    className="py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 bg-rose-600 text-white shadow hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Camera className="w-4 h-4" /> Clock Out
                  </button>
                </div>
              </>
            )}

            {empTab === 'riwayat' && (
              <div className="space-y-3">
                <h2 className="font-bold text-sm text-slate-700">Riwayat Kehadiran Saya</h2>
                {attendances.filter((a) => a.user_id === currentUser?.id).length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">Belum ada riwayat absensi.</p>
                ) : (
                  attendances
                    .filter((a) => a.user_id === currentUser?.id)
                    .map((item) => (
                      <div key={item.id} className="border rounded-xl p-3 flex items-center gap-3 bg-slate-50">
                        {item.foto_in_url ? (
                          <img src={item.foto_in_url} alt="Selfie" className="w-12 h-12 rounded-lg object-cover border" />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-slate-200 flex items-center justify-center">
                            <User className="w-5 h-5 text-slate-400" />
                          </div>
                        )}
                        <div className="flex-1 text-xs">
                          <p className="font-bold text-slate-800">{item.tanggal}</p>
                          <p className="text-slate-600 mt-0.5">
                            Masuk: <b>{formatTime(item.clock_in)}</b> • Pulang: <b>{formatTime(item.clock_out)}</b>
                          </p>
                          <span className="text-[10px] text-blue-600 font-semibold">{item.status_masuk}</span>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}

            {empTab === 'akun' && (
              <div className="space-y-4">
                <div className="border rounded-xl p-4 bg-slate-50 space-y-2 text-xs">
                  <p className="font-bold text-sm text-slate-800">{currentUser?.nama}</p>
                  <p className="text-slate-500">{currentUser?.email}</p>
                  <p>Cabang: <b>{userBranch?.nama || '-'}</b></p>
                  <p>
                    Status Wajah:{' '}
                    {currentUser?.face_descriptor ? (
                      <span className="text-emerald-600 font-semibold">Sudah Terdaftar</span>
                    ) : (
                      <span className="text-rose-600 font-semibold">Belum Terdaftar</span>
                    )}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-600">Ganti Akun Simulasi:</label>
                  <select
                    value={currentUser?.id || ''}
                    onChange={(e) => setCurrentUser(profiles.find((p) => p.id === e.target.value))}
                    className="w-full border rounded-xl p-2.5 text-xs bg-white"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nama} ({p.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </main>
        )}

        {/* Navigasi Bawah Karyawan */}
        {viewMode === 'employee' && (
          <nav className="border-t bg-white grid grid-cols-3 py-2 fixed bottom-0 w-full max-w-md">
            <button
              onClick={() => setEmpTab('absen')}
              className={`flex flex-col items-center text-[11px] font-medium ${empTab === 'absen' ? 'text-blue-600' : 'text-slate-400'}`}
            >
              <Clock className="w-5 h-5 mb-0.5" /> Absen
            </button>
            <button
              onClick={() => setEmpTab('riwayat')}
              className={`flex flex-col items-center text-[11px] font-medium ${empTab === 'riwayat' ? 'text-blue-600' : 'text-slate-400'}`}
            >
              <History className="w-5 h-5 mb-0.5" /> Riwayat
            </button>
            <button
              onClick={() => setEmpTab('akun')}
              className={`flex flex-col items-center text-[11px] font-medium ${empTab === 'akun' ? 'text-blue-600' : 'text-slate-400'}`}
            >
              <User className="w-5 h-5 mb-0.5" /> Akun
            </button>
          </nav>
        )}

        {/* ================= PANEL HRD ================= */}
        {viewMode === 'hrd' && (
          <div className="flex-1 flex flex-col md:flex-row">
            <aside className={`${drawerOpen ? 'block' : 'hidden'} md:block w-full md:w-56 border-r bg-slate-50 p-3 space-y-1`}>
              {[
                { id: 'ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
                { id: 'karyawan', label: 'Karyawan', icon: Users },
                { id: 'cabang', label: 'Cabang & GPS', icon: Building2 },
                { id: 'shift', label: 'Shift Kerja', icon: Clock },
                { id: 'jadwal', label: 'Jadwal', icon: Calendar },
                { id: 'laporan', label: 'Laporan Excel', icon: FileSpreadsheet },
              ].map((menu) => {
                const Icon = menu.icon;
                return (
                  <button
                    key={menu.id}
                    onClick={() => {
                      setHrdTab(menu.id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                      hrdTab === menu.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    <Icon className="w-4 h-4" /> {menu.label}
                  </button>
                );
              })}
            </aside>

            <main className="flex-1 p-5 space-y-5 overflow-y-auto">
              {hrdTab === 'ringkasan' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h2 className="font-bold text-base">Ringkasan Hari Ini ({todayStr})</h2>
                    <button
                      onClick={() =>
                        exportExcel(
                          attendances.filter((a) => a.tanggal === todayStr),
                          `Absensi_Hari_Ini_${todayStr}.xlsx`
                        )
                      }
                      className="flex items-center gap-1.5 bg-emerald-600 text-white text-xs font-semibold px-3 py-2 rounded-lg hover:bg-emerald-700"
                    >
                      <Download className="w-3.5 h-3.5" /> Unduh Hari Ini
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-4 rounded-xl bg-blue-50 border border-blue-100">
                      <p className="text-xs text-blue-600 font-medium">Total Karyawan</p>
                      <p className="text-2xl font-bold text-blue-900 mt-1">{profiles.length}</p>
                    </div>
                    <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-100">
                      <p className="text-xs text-emerald-600 font-medium">Hadir Hari Ini</p>
                      <p className="text-2xl font-bold text-emerald-900 mt-1">
                        {attendances.filter((a) => a.tanggal === todayStr).length}
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-100">
                      <p className="text-xs text-amber-600 font-medium">Terlambat</p>
                      <p className="text-2xl font-bold text-amber-900 mt-1">
                        {attendances.filter((a) => a.tanggal === todayStr && a.status_masuk === 'Terlambat').length}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {hrdTab === 'karyawan' && (
                <div className="space-y-4">
                  <h2 className="font-bold text-base">Data Karyawan & Pendaftaran Wajah</h2>
                  <form onSubmit={handleAddEmployee} className="grid grid-cols-1 md:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border">
                    <input
                      type="text"
                      placeholder="Nama Lengkap"
                      value={newEmp.nama}
                      onChange={(e) => setNewEmp({ ...newEmp, nama: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={newEmp.email}
                      onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <select
                      value={newEmp.cabang_id}
                      onChange={(e) => setNewEmp({ ...newEmp, cabang_id: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.nama}</option>
                      ))}
                    </select>
                    <button type="submit" className="bg-blue-600 text-white rounded-lg px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1">
                      <Plus className="w-4 h-4" /> Tambah
                    </button>
                  </form>

                  <div className="border rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-600">
                        <tr>
                          <th className="p-3">Nama</th>
                          <th className="p-3">Cabang</th>
                          <th className="p-3">Biometrik Wajah</th>
                          <th className="p-3">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {profiles.map((emp) => (
                          <tr key={emp.id}>
                            <td className="p-3 font-medium">{emp.nama}<br /><span className="text-slate-400">{emp.email}</span></td>
                            <td className="p-3">{branches.find((b) => b.id === emp.cabang_id)?.nama || '-'}</td>
                            <td className="p-3">
                              {emp.face_descriptor ? (
                                <span className="text-emerald-600 font-semibold flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Terdaftar
                                </span>
                              ) : (
                                <span className="text-rose-500 font-semibold">Belum Ada</span>
                              )}
                            </td>
                            <td className="p-3">
                              <button
                                onClick={() => openCamera('enroll', emp)}
                                className="bg-indigo-600 text-white px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1 hover:bg-indigo-700"
                              >
                                <ScanFace className="w-3.5 h-3.5" /> Daftarkan Wajah
                              </button>
                              <button
  onClick={() => handleDeleteEmployee(emp)}
  className="ml-1.5 text-xs bg-rose-50 text-rose-600 px-2.5 py-1.5 rounded-lg font-medium hover:bg-rose-100 inline-flex items-center gap-1"
  title="Hapus Karyawan"
>
  <Trash2 className="w-3.5 h-3.5" /> Hapus
</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {hrdTab === 'cabang' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h2 className="font-bold text-base">Cabang & Radius GPS</h2>
                    {userCoords && (
                      <button
                        type="button"
                        onClick={() =>
                          setNewBranch((prev) => ({
                            ...prev,
                            latitude: userCoords.lat.toString(),
                            longitude: userCoords.lng.toString(),
                          }))
                        }
                        className="text-xs bg-amber-100 text-amber-800 px-3 py-1.5 rounded-lg font-semibold"
                      >
                        Isi Koordinat Lokasi Saya Sekarang
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleAddBranch} className="grid grid-cols-2 md:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-xl border">
                    <input
                      type="text"
                      placeholder="Nama Cabang"
                      value={newBranch.nama}
                      onChange={(e) => setNewBranch({ ...newBranch, nama: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Latitude"
                      value={newBranch.latitude}
                      onChange={(e) => setNewBranch({ ...newBranch, latitude: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Longitude"
                      value={newBranch.longitude}
                      onChange={(e) => setNewBranch({ ...newBranch, longitude: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="number"
                      placeholder="Radius (meter)"
                      value={newBranch.radius_meter}
                      onChange={(e) => setNewBranch({ ...newBranch, radius_meter: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <button type="submit" className="bg-blue-600 text-white rounded-lg px-3 py-2 text-xs font-semibold">
                      Simpan Cabang
                    </button>
                  </form>

                  <div className="space-y-2">
                    {branches.map((b) => (
                      <div key={b.id} className="border rounded-xl p-3 flex justify-between items-center text-xs">
                        <div>
                          <p className="font-bold">{b.nama}</p>
                          <p className="text-slate-500">Lat: {b.latitude}, Lng: {b.longitude} • Radius: {b.radius_meter}m</p>
                        </div>
                        {userCoords && (
                          <button
                            onClick={async () => {
                              await supabase
                                .from('branches')
                                .update({ latitude: userCoords.lat, longitude: userCoords.lng })
                                .eq('id', b.id);
                              fetchAllData();
                            }}
                            className="bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg font-medium"
                          >
                            Set ke Posisi Saya
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {hrdTab === 'shift' && (
                <div className="space-y-4">
                  <h2 className="font-bold text-base">Pengaturan Shift Kerja</h2>
                  <form onSubmit={handleAddShift} className="grid grid-cols-2 md:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-xl border">
                    <input
                      type="text"
                      placeholder="Kode (cth: SIANG)"
                      value={newShift.kode}
                      onChange={(e) => setNewShift({ ...newShift, kode: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Nama Shift"
                      value={newShift.nama}
                      onChange={(e) => setNewShift({ ...newShift, nama: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="time"
                      value={newShift.jam_masuk}
                      onChange={(e) => setNewShift({ ...newShift, jam_masuk: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <input
                      type="time"
                      value={newShift.jam_pulang}
                      onChange={(e) => setNewShift({ ...newShift, jam_pulang: e.target.value })}
                      className="border rounded-lg px-3 py-2 text-xs bg-white"
                      required
                    />
                    <button type="submit" className="bg-blue-600 text-white rounded-lg px-3 py-2 text-xs font-semibold">
                      Tambah Shift
                    </button>
                  </form>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {shifts.map((s) => (
                      <div key={s.id} className="border rounded-xl p-3.5 text-xs bg-white">
                        <span className="bg-blue-100 text-blue-700 font-bold px-2 py-0.5 rounded">{s.kode}</span>
                        <p className="font-bold text-sm mt-1.5">{s.nama}</p>
                        <p className="text-slate-500 mt-0.5">Jam Kerja: {s.jam_masuk.slice(0, 5)} - {s.jam_pulang.slice(0, 5)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {hrdTab === 'jadwal' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">Jadwal Shift Karyawan</h2>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="border rounded-lg px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="border rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="p-3">Karyawan</th>
                          <th className="p-3">Shift Tanggal {selectedDate}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {profiles.map((emp) => {
                          const currentSch = schedules.find((sc) => sc.user_id === emp.id && sc.tanggal === selectedDate);
                          return (
                            <tr key={emp.id}>
                              <td className="p-3 font-medium">{emp.nama}</td>
                              <td className="p-3">
                                <select
                                  value={currentSch?.shift_id || ''}
                                  onChange={(e) => handleAssignSchedule(emp.id, e.target.value)}
                                  className="border rounded-lg px-2.5 py-1.5 bg-white"
                                >
                                  <option value="">OFF / Default</option>
                                  {shifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.nama} ({s.jam_masuk.slice(0, 5)}-{s.jam_pulang.slice(0, 5)})
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {hrdTab === 'laporan' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h2 className="font-bold text-base">Laporan Seluruh Kehadiran</h2>
                    <button
                      onClick={() => exportExcel(attendances, `Laporan_Absensi_SBP.xlsx`)}
                      className="flex items-center gap-1.5 bg-emerald-600 text-white text-xs font-semibold px-3 py-2 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" /> Export Excel (.xlsx)
                    </button>
                  </div>
                  <div className="border rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="p-3">Tanggal</th>
                          <th className="p-3">Karyawan</th>
                          <th className="p-3">Masuk</th>
                          <th className="p-3">Pulang</th>
                          <th className="p-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {attendances.map((a) => (
                          <tr key={a.id}>
                            <td className="p-3">{a.tanggal}</td>
                            <td className="p-3 font-medium">{profiles.find((p) => p.id === a.user_id)?.nama || '-'}</td>
                            <td className="p-3">{formatTime(a.clock_in)}</td>
                            <td className="p-3">{formatTime(a.clock_out)}</td>
                            <td className="p-3">{a.status_masuk}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </main>
          </div>
        )}

{/* MODAL PIN PANEL HRD */}
{pinModalOpen && (
  <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
    <form
      onSubmit={handleVerifyPin}
      className="w-full max-w-xs bg-white rounded-2xl p-5 space-y-4 shadow-xl"
    >
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2 text-blue-700 font-bold text-sm">
          <Lock className="w-4 h-4" /> Akses Panel HRD
        </div>
        <button
          type="button"
          onClick={() => setPinModalOpen(false)}
          className="p-1 rounded-full hover:bg-slate-100 text-slate-500"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-slate-500">
        Masukkan PIN admin untuk mengelola data karyawan, cabang, dan laporan.
      </p>

      <input
        type="password"
        inputMode="numeric"
        placeholder="Masukkan PIN HRD"
        value={pinInput}
        onChange={(e) => setPinInput(e.target.value)}
        className="w-full border rounded-xl px-3.5 py-2.5 text-center text-base tracking-widest font-mono focus:outline-none focus:border-blue-600"
        autoFocus
        required
      />

      {pinError && (
        <p className="text-xs text-rose-600 text-center font-medium">{pinError}</p>
      )}

      <button
        type="submit"
        className="w-full bg-blue-700 text-white py-2.5 rounded-xl text-xs font-bold hover:bg-blue-800"
      >
        Buka Panel HRD
      </button>
    </form>
  </div>
)}

        {/* MODAL KAMERA & LIVENESS */}
        {cameraModal.open && (
          <div className="fixed inset-0 bg-black/85 z-50 flex flex-col items-center justify-center p-4 text-white">
            <div className="w-full max-w-sm bg-slate-900 rounded-2xl p-4 space-y-4 border border-slate-700">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-400">
                  {cameraModal.mode === 'enroll' ? 'Pendaftaran Wajah' : `Verifikasi Liveness (${livenessStep}/4)`}
                </span>
                <button onClick={closeCamera} className="p-1 rounded-full bg-slate-800 hover:bg-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative w-64 h-64 mx-auto rounded-full overflow-hidden border-4 border-blue-500 shadow-lg bg-black">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
              </div>

              <p className="text-center text-sm font-semibold text-amber-300">{cameraMsg}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}