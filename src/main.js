import { startTV } from './tv.js';
import { startArtist } from './artist.js';
import { cleanCode } from './net.js';

const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const show = (id) => {
  for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
  $(id).classList.remove('hidden');
};

function host() {
  show('tvUI');
  startTV();
}

function join(code) {
  code = cleanCode(code);
  if (code.length !== 4) {
    $('codeInput').focus();
    $('joinErr').textContent = 'Type the 4-letter code shown on the TV';
    return;
  }
  $('artistCode').textContent = code;
  show('artistUI');
  startArtist(code);
}

$('hostBtn').onclick = host;
$('joinBtn').onclick = () => join($('codeInput').value);
$('codeInput').addEventListener('input', (e) => {
  e.target.value = cleanCode(e.target.value);
  $('joinErr').textContent = '';
  if (e.target.value.length === 4) $('joinBtn').focus();
});
$('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && join(e.target.value));

if (qs.has('host')) host();
else if (qs.get('code')) {
  $('codeInput').value = cleanCode(qs.get('code'));
  show('home');
} else show('home');
