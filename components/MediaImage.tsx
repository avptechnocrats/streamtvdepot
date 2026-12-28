import Image, { type ImageProps } from "next/image";
import { canOptimizeImage } from "@/lib/media-cdn";

export default function MediaImage(props: Omit<ImageProps, "src"> & { src: string }) {
    return <Image {...props} unoptimized={!canOptimizeImage(props.src)} />;
}
