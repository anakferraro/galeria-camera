import { StatusBar } from 'expo-status-bar';
import { Button, StyleSheet, View, Text, FlatList, Alert } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission, useFrameProcessor, useCameraFormat } from 'react-native-vision-camera';
import { useEffect, useState } from 'react';
import { runOnJS } from 'react-native-reanimated';
import { useSharedValue } from 'react-native-reanimated';
import { Worklets } from 'react-native-worklets-core';
import { PNG } from 'pngjs/browser';
import * as FileSystem from 'expo-file-system';
import { Buffer } from 'buffer';
import { Image } from 'expo-image';

export default function App() {

  const larguraRedimensionamento = 640 / 8;
  const alturaRedimensionamento = 480 / 8;
  const threshold = 128;

  const larguraFinal = alturaRedimensionamento;
  const alturaFinal = larguraRedimensionamento;

  const [cameraAtual, setCameraAtual] = useState('front');
  const device = useCameraDevice(cameraAtual);

  const { hasPermission, requestPermission } = useCameraPermission();
  const format = useCameraFormat(device, [{ videoResolution: { width: larguraRedimensionamento, height: alturaRedimensionamento }, }]);

  const capturar = useSharedValue(false);

  const [ultimaFotoBW, setUltimaFotoBW] = useState(null);
  const [ultimaFotoBI, setUltimaFotoBI] = useState(null);
  const [ultimaFotoLI, setUltimaFotoLI] = useState(null);

  // 🔹 novos estados da galeria
  const [modoGaleria, setModoGaleria] = useState(false);
  const [imagens, setImagens] = useState([]);

  const handleTrocarCamera = () => {
    if (cameraAtual === 'front')
      setCameraAtual('back');
    else
      setCameraAtual('front');
  }

  useEffect(() => {
    if (!hasPermission) {
      requestPermission();
    }
  }, [hasPermission, requestPermission]);

  const handleCapturar = () => {
    capturar.value = true;
  };

  // 🔹 função para listar imagens salvas
  const listarImagens = async () => {
    try {
      const files = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
      const pngs = files.filter(f => f.endsWith('.png')).map(f => FileSystem.documentDirectory + f);
      setImagens(pngs.reverse());
    } catch (ex) {
      console.log('Erro ao listar imagens', ex);
    }
  };

  const handleAbrirGaleria = async () => {
    await listarImagens();
    setModoGaleria(true);
  };

  const handleVoltarCamera = () => {
    setModoGaleria(false);
  };

  // 🔹 NOVA FUNÇÃO: apagar todas as fotos
  const handleApagarFotos = async () => {
    Alert.alert(
      "Apagar todas as fotos",
      "Tem certeza que deseja apagar todas as imagens salvas?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Apagar",
          style: "destructive",
          onPress: async () => {
            try {
              const files = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
              for (const file of files) {
                if (file.endsWith('.png')) {
                  await FileSystem.deleteAsync(FileSystem.documentDirectory + file);
                }
              }
              await listarImagens();
              Alert.alert("Sucesso", "Todas as fotos foram apagadas.");
            } catch (err) {
              console.log("Erro ao apagar fotos:", err);
            }
          }
        }
      ]
    );
  };

  // 🔹 NOVA FUNÇÃO: apagar uma foto específica
  const apagarImagem = async (filePath) => {
    Alert.alert(
      "Apagar foto",
      "Deseja realmente apagar esta foto?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Apagar",
          style: "destructive",
          onPress: async () => {
            try {
              await FileSystem.deleteAsync(filePath, { idempotent: true });
              await listarImagens(); // Atualiza a lista após apagar
            } catch (ex) {
              console.log("Erro ao apagar imagem", ex);
            }
          }
        }
      ]
    );
  };

  const saveImage = async (finalBuffer, name) => {

    try {
      const width = larguraFinal;
      const height = alturaFinal;
      const png = new PNG({ width, height });

      for (let i = 0; i < width * height; i++) {
        const val = finalBuffer[i];
        const idx = i * 4;

        png.data[idx] = val;
        png.data[idx + 1] = val;
        png.data[idx + 2] = val;
        png.data[idx + 3] = 255;
      }

      const chunks = PNG.sync.write(png);
      const base64Image = Buffer.from(chunks).toString('base64');

      const filePath = `${FileSystem.documentDirectory}${name}-${new Date().getTime()}.png`;
      await FileSystem.writeAsStringAsync(filePath, base64Image, {
        encoding: FileSystem.EncodingType.Base64
      });

      console.log('Imagem salva em:', filePath);

      if (name === 'bw')
        setUltimaFotoBW(filePath);
      else if (name === 'bin')
        setUltimaFotoBI(filePath);
      else if (name === 'lim')
        setUltimaFotoLI(filePath);
      return filePath;
    }
    catch (ex) {
      console.log(ex);
    }
  };

  const execute = Worklets.createRunOnJS((data) => {
    if (capturar.value) {
      capturar.value = false;

      saveImage(data, 'bw');

      const binarizacao = new Uint8Array(larguraFinal * alturaFinal);

      for (let i = 0; i < larguraFinal * alturaFinal; i++) {
        binarizacao[i] = data[i] > threshold ? 255 : 0;
      }

      saveImage(binarizacao, 'bin');

      const limiarizacao = new Uint8Array(larguraFinal * alturaFinal);

      for (let i = 0; i < larguraFinal * alturaFinal; i++) {
        limiarizacao[i] = data[i] > threshold ? data[i] : 0;
      }

      saveImage(limiarizacao, 'lim');
    }
  });

  const frameProcessor = useFrameProcessor((frame) => {
    'worklet';

    const buffer = frame.toArrayBuffer();
    const originalWidth = frame.width;
    const originalHeight = frame.height;

    const resizedWidth = larguraRedimensionamento;
    const resizedHeight = alturaRedimensionamento;

    const resizedBuffer = new Uint8Array(resizedWidth * resizedHeight);
    const widthRatio = originalWidth / resizedWidth;
    const heightRatio = originalHeight / resizedHeight;
    const yBuffer = new Uint8Array(buffer);

    for (let y = 0; y < resizedHeight; y++) {
      for (let x = 0; x < resizedWidth; x++) {
        const origX = Math.floor(x * widthRatio);
        const origY = Math.floor(y * heightRatio);
        const origIndex = origY * originalWidth + origX;
        const targetIndex = y * resizedWidth + x;

        resizedBuffer[targetIndex] = yBuffer[origIndex];
      }
    }

    const tempRotatedWidth = larguraFinal;
    const tempRotatedHeight = alturaFinal;

    const W = resizedHeight;
    const H = resizedWidth;

    const finalBuffer = new Uint8Array(W * H);

    for (let y = 0; y < resizedHeight; y++) {
      for (let x = 0; x < resizedWidth; x++) {

        const oldIndex = y * resizedWidth + x;

        const finalX = W - 1 - y;
        const finalY = x;

        const finalIndex = finalY * W + finalX;

        finalBuffer[finalIndex] = resizedBuffer[oldIndex];
      }
    }

    execute(finalBuffer);

  }, []);

  if (!device) {
    return <View style={styles.container}><Text>Dispositivo de câmera não encontrado</Text></View>;
  }

  // 🔹 exibição da galeria se ativo
  if (modoGaleria) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', paddingTop: 40 }}>
        <Text style={{ color: '#fff', fontSize: 20, textAlign: 'center', marginBottom: 10 }}>📸 Galeria</Text>
        <FlatList
          data={imagens}
          keyExtractor={(item) => item}
          numColumns={3}
          renderItem={({ item }) => (
            <View style={{ margin: 6, alignItems: 'center' }}>
              <Image
                source={item}
                style={{ width: 110, height: 160, borderRadius: 8 }}
                contentFit="cover"
              />
              <Button
                title="❌"
                color="black"
                onPress={() => apagarImagem(item)}
              />
            </View>
          )}
        />
        <View style={{ alignItems: 'center', marginVertical: 12, gap: 8 }}>
          <Button title="Voltar para câmera" onPress={handleVoltarCamera} />
          <Button title="Apagar todas as fotos" color="red" onPress={handleApagarFotos} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Camera
        style={{ ...StyleSheet.absoluteFillObject }}
        device={device}
        isActive={true}
        frameProcessor={frameProcessor}
        pixelFormat="yuv"
        format={format}
      />

      <View style={{
        position: 'absolute',
        right: 16,
        top: 32,
        display: 'flex',
        flexDirection: 'row-reverse'
      }}>
        <Image
          style={{ width: 120, height: 160 }}
          source={ultimaFotoBW}
          contentFit="cover"
          transition={1000}
        />
        <Image
          style={{ width: 120, height: 160 }}
          source={ultimaFotoLI}
          contentFit="cover"
          transition={1000}
        />
        <Image
          style={{ width: 120, height: 160 }}
          source={ultimaFotoBI}
          contentFit="cover"
          transition={1000}
        />
      </View>

      <View style={{
        position: 'absolute',
        bottom: 48,
        left: 0,
        right: 0,
        alignItems: 'center',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        rowGap: 8,
        transform: [{ 'rotate': '90deg' }]
      }}>
        <Button title="Capturar" onPress={handleCapturar} />
        <Button title="Trocar" onPress={handleTrocarCamera} />
        <Button title="Galeria" onPress={handleAbrirGaleria} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
