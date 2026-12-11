import { t as WebPlugin } from "./index-B4Yr9Mg0.js";
// node_modules/@capacitor-community/text-to-speech/dist/esm/web.js
var TextToSpeechWeb = class extends WebPlugin {
	constructor() {
		super();
		this.speechSynthesis = null;
		if ("speechSynthesis" in window) {
			this.speechSynthesis = window.speechSynthesis;
			window.addEventListener("beforeunload", () => {
				this.stop();
			});
		}
	}
	async speak(options) {
		if (!this.speechSynthesis) this.throwUnsupportedError();
		await this.stop();
		const speechSynthesis = this.speechSynthesis;
		const utterance = this.createSpeechSynthesisUtterance(options);
		return new Promise((resolve, reject) => {
			utterance.onend = () => {
				resolve();
			};
			utterance.onerror = (event) => {
				reject(event);
			};
			speechSynthesis.speak(utterance);
		});
	}
	async stop() {
		if (!this.speechSynthesis) this.throwUnsupportedError();
		this.speechSynthesis.cancel();
	}
	async getSupportedLanguages() {
		return { languages: this.getSpeechSynthesisVoices().map((voice) => voice.lang).filter((v, i, a) => a.indexOf(v) == i) };
	}
	async getSupportedVoices() {
		return { voices: this.getSpeechSynthesisVoices() };
	}
	async isLanguageSupported(options) {
		return { supported: (await this.getSupportedLanguages()).languages.includes(options.lang) };
	}
	async openInstall() {
		this.throwUnimplementedError();
	}
	createSpeechSynthesisUtterance(options) {
		const voices = this.getSpeechSynthesisVoices();
		const utterance = new SpeechSynthesisUtterance();
		const { text, lang, rate, pitch, volume, voice } = options;
		if (voice !== void 0) utterance.voice = voices[voice];
		if (volume !== void 0) utterance.volume = volume >= 0 && volume <= 1 ? volume : 1;
		if (rate !== void 0) utterance.rate = rate >= .1 && rate <= 10 ? rate : 1;
		if (pitch !== void 0) utterance.pitch = pitch >= 0 && pitch <= 2 ? pitch : 2;
		if (lang) utterance.lang = lang;
		utterance.text = text;
		return utterance;
	}
	getSpeechSynthesisVoices() {
		if (!this.speechSynthesis) this.throwUnsupportedError();
		if (!this.supportedVoices || this.supportedVoices.length < 1) this.supportedVoices = this.speechSynthesis.getVoices();
		return this.supportedVoices;
	}
	throwUnsupportedError() {
		throw this.unavailable("SpeechSynthesis API not available in this browser.");
	}
	throwUnimplementedError() {
		throw this.unimplemented("Not implemented on web.");
	}
};
export { TextToSpeechWeb };
