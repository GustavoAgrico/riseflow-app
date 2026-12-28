# Modelos que vão dentro do app

`voz.rnnn`: modelo RNNoise "somnolent-hogwash" (fala + ruído de gravação) do repositório
[GregorR/rnnoise-models](https://github.com/GregorR/rnnoise-models). O README de lá informa
que os modelos não são obra criativa e não estão sujeitos a direito autoral. É usado pelo
filtro `arnndn` do FFmpeg na opção "Remover ruído: IA (forte, para fala)".

`selfie-segmentation.onnx`: MediaPipe Selfie Segmentation (Google, Apache-2.0), convertido para
ONNX por [onnx-community](https://huggingface.co/onnx-community/mediapipe_selfie_segmentation).
Recorta a pessoa no "Texto atrás da pessoa" (`server/src/pipeline/personMask.js`).
