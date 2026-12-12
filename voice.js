// 听写只写入草稿。切场、离开页面或取消时，同步终止录音、语音请求和播放。
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let voiceTask = null;

function roomNotice() {
  const mode = session.ai ? '场景与对话将发送给配置的模型。' : '本地练习使用预设台词和措辞提示。';
  const audio = state.cfg.voice === 'api'
    ? '录音（最长 60 秒）与朗读文字会发送给设置中的 API。'
    : '语音由浏览器服务处理，听写后请确认文字。';
  $('#room-notice').textContent = mode + audio;
}

function stopVoice() {
  voiceTask?.abort();
  voiceTask = null;
  endDictation = null;
  $('#dictate').disabled = Boolean(session?.busy);
  $('#dictate').classList.remove('recording');
  $('#dictate').replaceChildren(icon('mic'), '语音输入');
  $('#stop-playback').hidden = true;
  $('#cancel-voice').hidden = true;
  showStatus($('#voice-status'));
}

function startTask() {
  stopVoice();
  voiceTask = new AbortController();
  return voiceTask.signal;
}

function finishVoice(signal, message = '', error = false) {
  if (signal.aborted) return;
  stopVoice();
  showStatus($('#voice-status'), message, error);
}

function playAudio(blob, signal) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    function release() {
      audio.pause();
      signal.removeEventListener('abort', release);
      URL.revokeObjectURL(url);
      resolve();
    }
    function failed() {
      reject(new Error('音频播放失败，请检查音频格式和浏览器的播放权限。'));
      release();
    }
    signal.addEventListener('abort', release, { once: true });
    audio.onended = release;
    audio.onerror = failed;
    audio.play().catch(failed);
  });
}

function browserSpeech(message, secondary, signal) {
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) throw new Error('当前浏览器不支持朗读，可以继续用文字练习。');
  const voices = synth.getVoices().filter(v => /^zh/i.test(v.lang));
  const line = new SpeechSynthesisUtterance(message.speaker + '。' + message.content);
  line.lang = 'zh-CN';
  if (voices.length) line.voice = voices[secondary ? 1 : 0] || voices[0];
  return new Promise((resolve, reject) => {
    line.onend = resolve;
    line.onerror = () => reject(new Error('无法朗读，请检查设备的中文语音包或切换语音服务。'));
    signal.addEventListener('abort', () => {
      synth.cancel();
      resolve();
    }, { once: true });
    synth.speak(line);
  });
}

async function speak(messages) {
  const signal = startTask();
  $('#stop-playback').hidden = false;
  try {
    for (const message of messages) {
      signal.throwIfAborted();
      const secondary = session.scene.mode === 'group' && session.scene.other === message.speaker;
      if (state.cfg.voice === 'api') {
        const audio = await modelRequest('audio/speech', {
          model: state.cfg.tts, input: message.content, voice: secondary ? 'nova' : 'alloy',
        }, { signal });
        signal.throwIfAborted();
        await playAudio(audio, signal);
      } else {
        await browserSpeech(message, secondary, signal);
      }
    }
    finishVoice(signal);
  } catch (error) {
    finishVoice(signal, error.message, true);
  }
}

function insertSpeech(signal, words) {
  if (signal.aborted) return;
  const input = $('#user-input');
  const text = input.value + words;
  input.value = text.slice(0, input.maxLength);
  input.focus();
  finishVoice(signal, text.length > input.maxLength ? '超过字数限制，仅填入可容纳的部分。' : '已转为文字，请检查后发送。');
}

function browserDictation(signal) {
  if (!Recognition) throw new Error('此浏览器不支持语音输入，请使用键盘或切换语音服务。');
  const recognition = new Recognition();
  recognition.lang = 'zh-CN';
  recognition.interimResults = false;
  recognition.onresult = event => {
    insertSpeech(signal, Array.from(event.results).map(result => result[0].transcript).join(''));
  };
  recognition.onerror = event => {
    const issues = {
      'not-allowed': '请允许使用麦克风，或改用键盘输入。',
      'no-speech': '没有听到声音，请再试一次。',
      'audio-capture': '未能使用麦克风，请检查设备。',
      network: '语音服务网络不可用，请使用键盘输入。',
    };
    finishVoice(signal, issues[event.error] || '语音识别不可用，请改用文字。', true);
  };
  recognition.onend = () => finishVoice(signal);
  signal.addEventListener('abort', () => recognition.abort(), { once: true });
  recognition.start();
  return () => recognition.stop();
}

async function apiDictation(signal) {
  if (!state.cfg.key) throw new Error('请在设置中填写 API Key，或切换至浏览器语音。');
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error('录音需要支持麦克风的浏览器和 HTTPS 或本机环境。');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) {
    release();
    return;
  }
  signal.addEventListener('abort', release, { once: true });
  const mime = ['audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mime) throw new Error('当前浏览器无法录制支持的音频格式，请切换至浏览器语音。');
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks = [];
  recorder.ondataavailable = event => chunks.push(event.data);
  recorder.onerror = () => finishVoice(signal, '录音失败，请检查麦克风。', true);
  recorder.onstop = async () => {
    release();
    if (signal.aborted) return;
    $('#dictate').disabled = true;
    showStatus($('#voice-status'), '正在转写录音…');
    try {
      const form = new FormData();
      form.append('file', new Blob(chunks, { type: mime }), mime === 'audio/mp4' ? 'voice.mp4' : 'voice.webm');
      form.append('model', state.cfg.stt);
      form.append('language', 'zh');
      const result = await modelRequest('audio/transcriptions', form, { signal });
      insertSpeech(signal, requiredText(result?.text, 10000));
    } catch (error) {
      finishVoice(signal, error.message, true);
    }
  };
  recorder.start();
  const stop = () => {
    if (recorder.state === 'recording') recorder.stop();
  };
  const timeout = setTimeout(stop, 60000);
  signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
  return stop;
}

$('#speak-replies').onchange = event => {
  if (!event.target.checked) stopVoice();
  else if (session?.messages.length) speak(session.messages.filter(m => m.role === 'assistant').slice(-1));
};

$('#stop-playback').onclick = stopVoice;
$('#cancel-voice').onclick = stopVoice;
window.addEventListener('pagehide', stopVoice);

let endDictation;
$('#dictate').onclick = async () => {
  if (voiceTask && $('#dictate').classList.contains('recording')) {
    $('#dictate').disabled = true;
    endDictation();
    return;
  }
  const signal = startTask();
  $('#dictate').disabled = true;
  $('#cancel-voice').hidden = false;
  try {
    const stop = state.cfg.voice === 'api' ? await apiDictation(signal) : browserDictation(signal);
    if (signal.aborted) return;
    endDictation = stop;
    $('#dictate').disabled = false;
    $('#dictate').replaceChildren(icon('mic'), '停止听写');
    $('#dictate').classList.add('recording');
    showStatus($('#voice-status'), '正在聆听…');
  } catch (error) {
    const message = error.name === 'NotAllowedError' ? '请允许浏览器使用麦克风。' : error.message;
    finishVoice(signal, message, true);
  }
};
