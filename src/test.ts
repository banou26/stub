// import { fetch } from '@mfkn/fkn-lib'
// import './lib'

// fetch(
//   'https://webtoon-phinf.pstatic.net/20200407_127/1586210898798HCxEY_PNG/158621089877210933325.png?type=opti',
//   {
//     headers: {
//       referer: 'https://www.webtoons.com/'
//     }
//   }
// )
//   .then(res => res.blob())
//   .then(blob => URL.createObjectURL(blob))
//   .then(url => {
//     const img = document.createElement('img')
//     img.src = url
//     document.body.appendChild(img)
//   })

  


// import { registerServiceWorker } from '@mfkn/fkn-lib'

// registerServiceWorker()
  
// console.log('test')


// todo: once https://developer.chrome.com/origintrials/#/view_trial/3378825620434714625 ships for real, try again
// (async () => {
//   const directory = await window.showDirectoryPicker({ startIn: 'desktop' })
//   const fileHandle = await (await directory.getFileHandle('[Group] Some Show - 06 [0A1B2C3D].mkv')).getFile()
//   const fileSize = fileHandle.size
//   let index = 0
//   const sliceLength = 5_000_000
//   while (index < fileSize) {
//       console.log(`writing ${index}-${index + sliceLength}`)
//       const buff = fileHandle.slice(index, index + sliceLength)
//       const newFileHandle = await directory.getFileHandle('copied.mkv', { create: true })
//       const writeStream = await newFileHandle.createWritable()
//       await writeStream.truncate(fileSize)
//       await writeStream.seek(index)
//       await buff.stream().pipeTo(writeStream)
//       index = index + sliceLength
//       console.log(`done writing ${index}-${index + sliceLength}`)
//       await new Promise(resolve => setTimeout(resolve, 2000))
//   }
//   console.log('finished')
// })()
