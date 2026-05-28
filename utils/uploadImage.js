const cloudinary = require('cloudinary').v2;

// Configure directly in this file
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true, // Force HTTPS
});

// exports.uploadToCloudinary = (buffer, filePath, size, isOriginal) =>
//   new Promise((resolve, reject) => {
//     const uploadStream = cloudinary.uploader.upload_stream(
//       {
//         transformation: [
//           { width: size.width, height: size.height, crop: 'fill' },

//           { quality: 'auto' },
//         ],
//         format: 'webp',
//         folder: `neurotech/${filePath}`,
//       },
//       (error, result) => {
//         if (error) reject(error);
//         else resolve(result);
//       },
//     );

//     uploadStream.end(buffer);
//   });

exports.uploadToCloudinary = (
  buffer,
  filePath,
  size = {},
  isOriginal = false,
) =>
  new Promise((resolve, reject) => {
    const params = {
      folder: `neurotech/${filePath}`,
      format: 'webp',
      resource_type: 'image',
    };

    const transformation = [];
    if (!isOriginal && (size.width || size.height)) {
      transformation.push({
        width: size.width,
        height: size.height,
        crop: 'fill',
      });
    }
    transformation.push({ quality: 'auto' });
    params.transformation = transformation;

    const uploadStream = cloudinary.uploader.upload_stream(
      params,
      (error, result) => (error ? reject(error) : resolve(result)),
    );

    uploadStream.end(buffer);
  });
