import alelade from '../../../assets/branding/teams/alelade.svg';
import uberEats from '../../../assets/branding/teams/uber-eats.svg';
import gotur from '../../../assets/branding/teams/gotur.svg';
import zigrosYemek from '../../../assets/branding/teams/zigros-yemek.svg';

/** Enough for a store in the lens on a screen with three pixels per CSS pixel. */
const SIZE = 384;

/** The square logos in the order of the team numbers, drawn once: the map is redrawn too often for the vectors. */
export async function loadStoreLogos(): Promise<HTMLCanvasElement[]> {
  return Promise.all([alelade, uberEats, gotur, zigrosYemek].map(async (url) => {
    const image = new Image(SIZE, SIZE);
    image.src = url;
    await image.decode();
    const logo = document.createElement('canvas');
    logo.width = logo.height = SIZE;
    logo.getContext('2d')!.drawImage(image, 0, 0, SIZE, SIZE);
    return logo;
  }));
}
